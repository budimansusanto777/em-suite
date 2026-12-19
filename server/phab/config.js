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

function readPem(path, home, what) {
  const full = resolve(home ?? process.cwd(), path);
  try {
    return { path: full, data: readFileSync(full) };
  } catch {
    throw new Error(`Could not read the client ${what} at ${full}`);
  }
}

/**
 * Reads the Phabricator settings. Returns null unless a URL and a token are found.
 * The environment comes first. With `home`, ~/.arcrc fills what the environment leaves out,
 * including the client certificate that arc sends (https.user-cert and https.user-key).
 */
export function phabConfig(env, { home } = {}) {
  let raw = env.PHABRICATOR_URL?.trim();
  let token = env.PHABRICATOR_TOKEN?.trim();
  const arc = home ? readArcrc(home) : null;
  let fromArcrc = false;
  if (!raw || !token) {
    if (arc?.broken) throw new Error('~/.arcrc could not be read as JSON.');
    const host = arc ? pickHost(arc, raw) : null;
    if (host) {
      const saved = arc.hosts[host]?.token;
      if (!token && (typeof saved !== 'string' || !saved)) throw new Error(`~/.arcrc has no Conduit token for ${host}. Set PHABRICATOR_TOKEN.`);
      fromArcrc = !raw || !token;
      raw ||= host;
      token ||= saved;
    }
  }
  if (!raw || !token) return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('PHABRICATOR_URL must start with https://');
  }
  // The URL is printed at start and sent to the server, so it must hold no password, and the API path goes after it.
  if (url.username || url.password || url.search || url.hash) {
    throw new Error('PHABRICATOR_URL must not hold a user name, password, query or fragment');
  }
  const local = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !local) throw new Error('PHABRICATOR_URL must start with https://');
  const config = { url: site(url.href), token };
  if (fromArcrc) config.fromArcrc = true;

  // arc's certificate is only sent to a host that ~/.arcrc lists.
  const arcCert = arc && !arc.broken && pickHost(arc, config.url) ? arc.config ?? {} : {};
  const envCert = env.PHABRICATOR_CERT?.trim();
  const certPath = envCert || arcCert['https.user-cert'];
  if (certPath) {
    // A certificate from the environment never takes the key from ~/.arcrc.
    const keyPath = env.PHABRICATOR_KEY?.trim() || (envCert ? null : arcCert['https.user-key']);
    const cert = readPem(certPath, home, 'certificate');
    config.cert = cert.data;
    config.certPath = cert.path;
    if (keyPath) config.key = readPem(keyPath, home, 'key').data;
  }
  return config;
}
