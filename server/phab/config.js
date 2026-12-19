/** Reads the Phabricator settings. Returns null unless both values are set. */
export function phabConfig(env) {
  const raw = env.PHABRICATOR_URL?.trim();
  const token = env.PHABRICATOR_TOKEN?.trim();
  if (!raw || !token) return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('PHABRICATOR_URL must start with https://');
  }
  // The URL is printed at start and sent to fetch, so it must hold no password, and the API path goes after it.
  if (url.username || url.password || url.search || url.hash) {
    throw new Error('PHABRICATOR_URL must not hold a user name, password, query or fragment');
  }
  const local = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !local) throw new Error('PHABRICATOR_URL must start with https://');
  return { url: url.origin + url.pathname.replace(/\/+$/, ''), token };
}
