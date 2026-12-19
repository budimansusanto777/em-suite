import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** `https://host/api/` and `https://host` name the same Phabricator. */
const site = (address) => {
  try {
    const url = new URL(address);
    return url.origin + url.pathname.replace(/\/+$/, '').replace(/\/api$/, '');
  } catch {
    return null;
  }
};

/** The parsed ~/.arcrc, null when there is none, or `{ broken: true }`. */
function readArcrc(home) {
  let text;
  try {
    text = readFileSync(join(home, '.arcrc'), 'utf8');
  } catch {
    return null;
  }
  try {
    const arc = JSON.parse(text);
    return arc && typeof arc === 'object' ? arc : { broken: true };
  } catch {
    return { broken: true };
  }
}

/** The arcrc host key to use: the one matching `wanted`, else config.default, else the only one. */
function pickHost(arc, wanted) {
  const hosts = Object.keys(arc.hosts ?? {});
  if (wanted) return hosts.find((host) => site(host) === site(wanted)) ?? null;
  const fallback = arc.config?.default;
  if (fallback) return hosts.find((host) => site(host) === site(fallback)) ?? null;
  if (hosts.length > 1) throw new Error('~/.arcrc lists several hosts. Set PHABRICATOR_URL to pick one.');
  return hosts[0] ?? null;
}

const text = (value) => (typeof value === 'string' ? value.trim() : '');

/**
 * Where each setting comes from: the environment, then the values saved in the app, then ~/.arcrc.
 * Each found value is `{ value, from }` with from 'env', 'saved' or 'arcrc'. The certificate's key
 * always comes from the same place as the certificate.
 */
export function phabSources(env, { home, saved = {} } = {}) {
  const layers = [
    ['env', { url: env.PHABRICATOR_URL, token: env.PHABRICATOR_TOKEN, cert: env.PHABRICATOR_CERT, key: env.PHABRICATOR_KEY }],
    ['saved', saved],
  ];
  const pick = (name) => {
    for (const [from, layer] of layers) if (text(layer[name])) return { value: text(layer[name]), from };
    return null;
  };
  let url = pick('url'), token = pick('token'), cert = pick('cert'), key = null;
  if (cert) {
    const sameLayer = text(Object.fromEntries(layers)[cert.from].key);
    if (sameLayer) key = { value: sameLayer, from: cert.from };
  }

  const arc = home ? readArcrc(home) : null;
  let arcHost = null, arcProblem = null;
  if (arc?.broken) arcProblem = '~/.arcrc could not be read as JSON.';
  else if (arc) {
    try {
      arcHost = pickHost(arc, url?.value);
    } catch (error) {
      arcProblem = error.message;
    }
  }
  if (arcHost) {
    const saved = text(arc.hosts[arcHost]?.token);
    url ??= { value: arcHost, from: 'arcrc' };
    if (!token && saved) token = { value: saved, from: 'arcrc' };
    if (!token && !saved) arcProblem = `~/.arcrc has no Conduit token for ${arcHost}. Set PHABRICATOR_TOKEN.`;
    // arc's certificate is only sent to a host that ~/.arcrc lists.
    const arcCert = text(arc.config?.['https.user-cert']);
    if (!cert && arcCert) {
      cert = { value: arcCert, from: 'arcrc' };
      const arcKey = text(arc.config?.['https.user-key']);
      key = arcKey ? { value: arcKey, from: 'arcrc' } : null;
    }
  }
  return { url, token, cert, key, arcProblem };
}

function readPem(path, home, what) {
  const full = resolve(home ?? process.cwd(), path);
  try {
    return { path: full, data: readFileSync(full) };
  } catch {
    throw new Error(`Could not read the client ${what} at ${full}`);
  }
}

/**
 * Reads the Phabricator settings. Returns null unless an address and a token are found.
 * The environment comes first, then `saved` (what the settings dialog stored), then ~/.arcrc when `home` is given.
 */
export function phabConfig(env, { home, saved = {} } = {}) {
  const src = phabSources(env, { home, saved });
  if (!src.url || !src.token) {
    if (src.arcProblem) throw new Error(src.arcProblem);
    return null;
  }
  const name = src.url.from === 'env' ? 'PHABRICATOR_URL' : 'The address';
  let url;
  try {
    url = new URL(src.url.value);
  } catch {
    throw new Error(`${name} must start with https://`);
  }
  // The URL is printed at start and sent to the server, so it must hold no password, and the API path goes after it.
  if (url.username || url.password || url.search || url.hash) {
    throw new Error(`${name} must not hold a user name, password, query or fragment`);
  }
  const local = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !local) throw new Error(`${name} must start with https://`);
  const config = { url: site(url.href), token: src.token.value };
  if (src.url.from === 'arcrc' || src.token.from === 'arcrc') config.fromArcrc = true;
  if (src.cert) {
    const cert = readPem(src.cert.value, home, 'certificate');
    config.cert = cert.data;
    config.certPath = cert.path;
    if (src.key) config.key = readPem(src.key.value, home, 'key').data;
  }
  return config;
}
