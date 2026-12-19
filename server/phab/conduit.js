// Read-only Conduit client. Only the methods in ALLOWED are ever called.
import http from 'node:http';
import https from 'node:https';

export const ALLOWED = new Set([
  'conduit.query', 'user.search', 'maniphest.search', 'edge.search', 'maniphest.query', 'maniphest.querystatuses',
]);

const MAX_PAGES = 20;

export class PhabError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PhabError';
  }
}

/** `reason` says why, for the terminal. It never holds the token. */
const unreachable = (reason) => Object.assign(new PhabError('Phabricator could not be reached.'), { reason });

/** Posts the form and returns the body text. Redirects are never followed: a sign-in page must not get the token. */
function post(config, address, body, timeoutMs) {
  const url = new URL(address);
  const client = url.protocol === 'https:' ? https : http;
  // A client certificate is needed when Phabricator sits behind a proxy that checks one.
  const tls = url.protocol === 'https:' && config.cert ? { cert: config.cert, ...(config.key && { key: config.key }) } : {};
  return new Promise((resolve, reject) => {
    const req = client.request(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(body) },
      signal: AbortSignal.timeout(timeoutMs),
      ...tls,
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400) { res.resume(); reject(unreachable('redirect')); return; }
      if (res.statusCode !== 200) { res.resume(); reject(unreachable(`HTTP ${res.statusCode}`)); return; }
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(body);
  });
}

const why = (error) => (error?.name === 'TimeoutError' || error?.cause?.name === 'TimeoutError' ? 'timeout' : error?.code ?? error?.name ?? 'unknown');

export async function conduit(config, method, params = {}, { timeoutMs = 15000 } = {}) {
  if (!config || typeof config.url !== 'string' || !config.url || typeof config.token !== 'string' || !config.token) {
    throw new PhabError('Phabricator is not configured.');
  }
  if (!ALLOWED.has(method)) throw new PhabError(`EM-Suite does not use ${method}.`);
  const body = new URLSearchParams({
    params: JSON.stringify({ ...params, __conduit__: { token: config.token } }),
    output: 'json',
  });
  let text;
  try {
    text = await post(config, `${config.url.replace(/\/+$/, '')}/api/${method}`, body.toString(), timeoutMs);
  } catch (error) {
    throw error instanceof PhabError ? error : unreachable(why(error));
  }
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw unreachable('not JSON');
  }
  if (!payload || typeof payload !== 'object') throw unreachable('not JSON');
  if (payload.error_code) {
    throw new PhabError(`Phabricator refused the request: ${payload.error_info ?? payload.error_code}`);
  }
  return payload.result;
}

export async function searchAll(config, method, params) {
  const all = [];
  let after = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await conduit(config, method, { ...params, limit: 100, after });
    if (!Array.isArray(result?.data)) throw unreachable('no data');
    all.push(...result.data);
    after = result?.cursor?.after ?? null;
    if (after === null) return all;
  }
  throw new PhabError('Phabricator returned too many results.');
}
