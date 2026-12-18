import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { todayLocal } from '../shared/dates.js';
import * as catalog from './catalog.js';
import { InputError, tx } from './db.js';
import * as followups from './followups.js';
import * as meetings from './meetings.js';
import { refresh } from './phab/refresh.js';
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
  if (size > MAX_BODY) throw new HttpError(413, 'The request is too large.');
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'The request could not be read.');
  }
}

function run(db, body, today) {
  const command = COMMANDS.get(body?.name);
  if (!command) throw new HttpError(400, 'Unknown command.');
  const args = body.args ?? {};
  tx(db, () => {
    command(db, args, today);
    if (body.inMeeting && Object.hasOwn(DISCUSSES, body.name)) {
      meetings.discuss(db, { itemId: args.id, outcome: DISCUSSES[body.name] });
    }
  });
}

/** Writes only come from this app's own page, as JSON. */
function checkWrite(req, hosts) {
  if (!hosts.some((host) => req.headers.origin === `http://${host}`)) throw new HttpError(403, 'This request origin is not allowed.');
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'The body must be JSON.');
}

async function staticFile(url) {
  let path;
  try {
    path = decodeURIComponent(new URL(url, 'http://localhost').pathname);
  } catch {
    throw new HttpError(404, 'Not found.');
  }
  const base = path.startsWith('/shared/') ? join(ROOT, 'shared') : join(ROOT, 'public');
  const file = path.startsWith('/shared/') ? join(ROOT, path) : join(base, path === '/' ? 'index.html' : path);
  const type = MIME[extname(file)];
  if (!type || path.includes('\0') || !file.startsWith(base + sep)) throw new HttpError(404, 'Not found.');
  try {
    return { type, body: await readFile(file) };
  } catch {
    throw new HttpError(404, 'Not found.');
  }
}

export function createApp(db, { now = () => new Date(), phab = null } = {}) {
  async function handle(req) {
    const hosts = ['localhost', '127.0.0.1'].map((name) => `${name}:${req.socket.localPort}`);
    if (!hosts.includes(req.headers.host)) throw new HttpError(403, 'This address is not allowed.');
    const route = `${req.method} ${req.url}`;
    if (route === 'GET /api/state') return { json: readState(db, { configured: Boolean(phab) }) };
    if (route === 'POST /api/command') {
      checkWrite(req, hosts);
      run(db, await readBody(req), todayLocal(now()));
      return { json: readState(db, { configured: Boolean(phab) }) };
    }
    if (route === 'POST /api/phab/refresh') {
      checkWrite(req, hosts);
      await readBody(req);
      if (!phab) throw new HttpError(400, 'Phabricator is not set up.');
      await refresh(db, phab, todayLocal(now()));
      return { json: readState(db, { configured: true }) };
    }
    if (req.method === 'GET') return staticFile(req.url);
    throw new HttpError(404, 'Not found.');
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
        result = { json: { error: 'Could not save. Try again.' } };
      }
    }
    const body = result.json ? JSON.stringify(result.json) : result.body;
    res.writeHead(status, { ...HEADERS, 'Content-Type': result.type ?? 'application/json; charset=utf-8' });
    res.end(body);
  });
}
