// Read-only Conduit client. Only the methods in ALLOWED are ever called.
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

const unreachable = () => new PhabError('Phabricator could not be reached.');

export async function conduit(config, method, params = {}, { timeoutMs = 15000 } = {}) {
  if (!config || typeof config.url !== 'string' || !config.url || typeof config.token !== 'string' || !config.token) {
    throw new PhabError('Phabricator is not configured.');
  }
  if (!ALLOWED.has(method)) throw new PhabError(`EM-Suite does not use ${method}.`);
  const body = new URLSearchParams({
    params: JSON.stringify({ ...params, __conduit__: { token: config.token } }),
    output: 'json',
  });
  let payload;
  try {
    const res = await fetch(`${config.url.replace(/\/+$/, '')}/api/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw unreachable();
    payload = await res.json();
  } catch {
    throw unreachable();
  }
  if (!payload || typeof payload !== 'object') throw unreachable();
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
    if (!Array.isArray(result?.data)) throw unreachable();
    all.push(...result.data);
    after = result?.cursor?.after ?? null;
    if (after === null) return all;
  }
  throw new PhabError('Phabricator returned too many results.');
}
