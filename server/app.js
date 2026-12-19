import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { todayLocal } from '../shared/dates.js';
import * as catalog from './catalog.js';
import { InputError, tx } from './db.js';
import * as followups from './followups.js';
import * as links from './links.js';
import * as meetings from './meetings.js';
import { PhabError } from './phab/conduit.js';
import { CHECKS, previewEpic, REFRESH_AFTER } from './phab/checks.js';
import { refresh, refreshAfterSave } from './phab/refresh.js';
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

const COMMANDS = new Map(Object.entries({ ...catalog, ...schedule, ...meetings, ...followups, ...links }));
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

/**
 * The args of a command. `phabChecked` and `phabLinkChanged` are only ever set by a Phabricator check, never by the browser.
 * The checks read Phabricator here, before the transaction, because no network call may run inside one.
 */
async function checkedArgs(db, phab, body) {
  if (!COMMANDS.has(body?.name)) throw new HttpError(400, 'Unknown command.');
  const raw = body.args ?? {};
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new HttpError(400, 'The request could not be read.');
  const args = { ...raw, phabChecked: false, phabLinkChanged: false };
  return phab && CHECKS[body.name] ? CHECKS[body.name](db, phab, args) : args;
}

/** True when the command linked a checklist that the copy may not hold yet. */
const needsRefresh = (name, args) => REFRESH_AFTER.has(name) && args.phabChecked === true && args.phabLinkChanged === true;

function run(db, body, args, today) {
  const command = COMMANDS.get(body.name);
  tx(db, () => {
    command(db, args, today);
    if (body.inMeeting && Object.hasOwn(DISCUSSES, body.name)) {
      meetings.discuss(db, { itemId: args.id, outcome: DISCUSSES[body.name] });
    }
  });
}

/** Refuses a request sent from another page. With `required`, a request with no origin is refused too. */
function checkOrigin(req, hosts, required) {
  const { origin } = req.headers;
  if (origin === undefined && !required) return;
  if (!hosts.some((host) => origin === `http://${host}`)) throw new HttpError(403, 'This request origin is not allowed.');
}

/** Writes only come from this app's own page, as JSON. */
function checkWrite(req, hosts) {
  checkOrigin(req, hosts, true);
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

/**
 * `phab` is a fixed config, for tests. `phabSettings` (see phab/settings.js) holds one the person can change in the app.
 */
export function createApp(db, { now = () => new Date(), phab: fixed = null, phabSettings = null } = {}) {
  const current = () => (phabSettings ? phabSettings.config : fixed);
  const state = () => readState(db, { configured: Boolean(current()), phabOff: !current() });

  async function handle(req) {
    const phab = current();
    const hosts = ['localhost', '127.0.0.1'].map((name) => `${name}:${req.socket.localPort}`);
    if (!hosts.includes(req.headers.host)) throw new HttpError(403, 'This address is not allowed.');
    const route = `${req.method} ${req.url}`;
    if (route === 'GET /api/state') return { json: state() };
    if (route === 'POST /api/command') {
      checkWrite(req, hosts);
      const body = await readBody(req);
      const args = await checkedArgs(db, phab, body);
      const today = todayLocal(now());
      run(db, body, args, today);
      if (needsRefresh(body.name, args)) {
        // The command is saved. A refresh that cannot save its copy must not turn that into an error.
        await refreshAfterSave(db, phab, today).catch(() => console.error('The Phabricator copy could not be saved after a command.'));
      }
      return { json: state() };
    }
    if (route === 'GET /api/phab/settings') {
      // It names local file paths, so another page must not read it. A same-origin GET carries no Origin.
      checkOrigin(req, hosts, false);
      if (!phabSettings) throw new HttpError(400, 'Phabricator settings cannot be changed in this copy of the app.');
      return { json: phabSettings.view() };
    }
    if (route === 'POST /api/phab/settings') {
      checkWrite(req, hosts);
      const body = await readBody(req);
      if (!phabSettings) throw new HttpError(400, 'Phabricator settings cannot be changed in this copy of the app.');
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'The request could not be read.');
      const result = await phabSettings.save(body);
      return { json: { result, settings: phabSettings.view(), state: state() } };
    }
    if (req.method === 'GET' && req.url.startsWith('/api/phab/task?')) {
      // This read reaches Phabricator, so another page must not start it.
      checkOrigin(req, hosts, false);
      if (!phab) throw new HttpError(400, 'Phabricator is not set up.');
      try {
        return { json: await previewEpic(phab, new URLSearchParams(req.url.slice(req.url.indexOf('?') + 1)).get('id')) };
      } catch (error) {
        if (error instanceof PhabError) throw new HttpError(400, 'Phabricator could not be reached.');
        throw error;
      }
    }
    if (route === 'POST /api/phab/refresh') {
      checkWrite(req, hosts);
      await readBody(req);
      if (!phab) throw new HttpError(400, 'Phabricator is not set up.');
      await refresh(db, phab, todayLocal(now()));
      return { json: state() };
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
