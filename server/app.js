import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { todayLocal } from '../shared/dates.js';
import * as catalog from './catalog.js';
import { InputError, tx } from './db.js';
import * as followups from './followups.js';
import * as meetings from './meetings.js';
import * as schedule from './schedule.js';
import { readState } from './state.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const MAX_BODY = 1024 * 1024;
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const HEADERS = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

const COMMANDS = new Map(Object.entries({ ...catalog, ...schedule, ...meetings, ...followups }));
/** Commands that count as discussing the item when sent from the 1 on 1 page. */
const DISCUSSES = { setTarget: 'late', finishItem: 'done' };

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= MAX_BODY) chunks.push(chunk);
  }
  if (size > MAX_BODY) throw new HttpError(413, 'Isian terlalu besar.');
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Permintaan tidak bisa dibaca.');
  }
}

function run(db, body, today) {
  const command = COMMANDS.get(body?.name);
  if (!command) throw new HttpError(400, 'Perintah tidak dikenal.');
  const args = body.args ?? {};
  tx(db, () => {
    command(db, args, today);
    if (body.inMeeting && Object.hasOwn(DISCUSSES, body.name)) {
      meetings.discuss(db, { itemId: args.id, outcome: DISCUSSES[body.name] });
    }
  });
}

async function staticFile(url) {
  let path;
  try {
    path = decodeURIComponent(new URL(url, 'http://localhost').pathname);
  } catch {
    throw new HttpError(404, 'Tidak ditemukan.');
  }
  const base = path.startsWith('/shared/') ? join(ROOT, 'shared') : join(ROOT, 'public');
  const file = path.startsWith('/shared/') ? join(ROOT, path) : join(base, path === '/' ? 'index.html' : path);
  const type = MIME[extname(file)];
  if (!type || path.includes('\0') || !file.startsWith(base + sep)) throw new HttpError(404, 'Tidak ditemukan.');
  try {
    return { type, body: await readFile(file) };
  } catch {
    throw new HttpError(404, 'Tidak ditemukan.');
  }
}

export function createApp(db, { now = () => new Date() } = {}) {
  async function handle(req) {
    const hosts = ['localhost', '127.0.0.1'].map((name) => `${name}:${req.socket.localPort}`);
    if (!hosts.includes(req.headers.host)) throw new HttpError(403, 'Alamat ini tidak diizinkan.');
    const route = `${req.method} ${req.url}`;
    if (route === 'GET /api/state') return { json: readState(db) };
    if (route === 'POST /api/command') {
      if (!hosts.some((host) => req.headers.origin === `http://${host}`)) throw new HttpError(403, 'Asal permintaan tidak diizinkan.');
      if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'Isi harus JSON.');
      run(db, await readBody(req), todayLocal(now()));
      return { json: readState(db) };
    }
    if (req.method === 'GET') return staticFile(req.url);
    throw new HttpError(404, 'Tidak ditemukan.');
  }

  return createServer(async (req, res) => {
    let status = 200, result;
    try {
      result = await handle(req);
    } catch (error) {
      if (error instanceof InputError) {
        status = 400;
        result = { json: { error: error.message, field: error.field, row: error.row } };
      } else if (error instanceof HttpError) {
        status = error.status;
        result = { json: { error: error.message } };
      } else {
        console.error(error);
        status = 500;
        result = { json: { error: 'Gagal menyimpan. Coba lagi.' } };
      }
    }
    const body = result.json ? JSON.stringify(result.json) : result.body;
    res.writeHead(status, { ...HEADERS, 'Content-Type': result.type ?? 'application/json; charset=utf-8' });
    res.end(body);
  });
}
