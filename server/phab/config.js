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
  const local = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !local) throw new Error('PHABRICATOR_URL must start with https://');
  return { url: raw.replace(/\/+$/, ''), token };
}
