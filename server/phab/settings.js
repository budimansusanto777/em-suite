// The Phabricator settings the lead chooses in the app. They live in their own file, readable by
// this user only, and never in the database: the database is copied to backups every day.
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { InputError } from '../db.js';
import { conduit } from './conduit.js';
import { phabConfig, phabSources } from './config.js';

const FIELDS = ['url', 'token', 'cert', 'key'];
const text = (value) => (typeof value === 'string' ? value.trim() : '');

/** A line for the person: what failed, and for a sign-in redirect what usually fixes it. */
export function explain(error) {
  if (error?.reason === 'redirect') {
    return 'Phabricator sent a sign-in page. If arc needs a client certificate for this address, fill in the certificate and key.';
  }
  return `${error?.message ?? 'Phabricator could not be reached.'}${error?.reason ? ` Reason: ${error.reason}.` : ''}`;
}

/** The field a config error is about, so the dialog can point at it. */
const fieldOf = (message) => {
  if (/certificate/.test(message)) return 'cert';
  if (/ key /.test(message)) return 'key';
  if (/token/i.test(message)) return 'token';
  return 'url';
};

function readSaved(file) {
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    return { saved: saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}, broken: false };
  } catch (error) {
    return { saved: {}, broken: error.code !== 'ENOENT' };
  }
}

function writeSaved(file, saved) {
  const temp = `${file}.tmp`;
  writeFileSync(temp, `${JSON.stringify(saved, null, 2)}\n`, { mode: 0o600 });
  renameSync(temp, file);
}

/**
 * Holds the current Phabricator config and changes it. `config` is null while the feature is off or not set up.
 * `check(config)` must reject when Phabricator does not answer; it defaults to a read-only conduit.query.
 */
export function phabSettings({ env, home, file, check = (config) => conduit(config, 'conduit.query', {}) }) {
  let { saved, broken } = readSaved(file);
  let config = null, problem = null;

  const enabled = () => saved.enabled ?? Boolean(text(env.PHABRICATOR_URL) && text(env.PHABRICATOR_TOKEN));
  function load() {
    config = null;
    problem = broken ? 'The saved Phabricator settings could not be read, so they were left out.' : null;
    if (!enabled()) return;
    try {
      config = phabConfig(env, { home, saved });
      if (!config) problem ??= 'No address or Conduit token yet.';
    } catch (error) {
      problem = error.message;
    }
  }
  load();

  return {
    get config() { return config; },

    /** What the dialog shows. The token is only ever reported as saved or not. */
    view() {
      const src = phabSources(env, { home, saved });
      const field = (name) => ({ value: text(saved[name]), from: src[name]?.from ?? null, shown: src[name]?.value ?? '' });
      return {
        enabled: enabled(),
        problem,
        url: field('url'),
        token: { saved: Boolean(text(saved.token)), from: src.token?.from ?? null },
        cert: field('cert'),
        key: field('key'),
      };
    },

    /**
     * Saves the choice. An empty token keeps the saved one. Values that cannot work are refused and nothing is saved;
     * a Phabricator that does not answer is saved anyway, so a closed VPN does not lose what was typed.
     */
    async save(input) {
      const next = { enabled: input?.enabled === true };
      for (const name of FIELDS) {
        const value = text(input?.[name]) || (name === 'token' ? text(saved.token) : '');
        if (value) next[name] = value;
      }
      let candidate = null;
      if (next.enabled) {
        try {
          candidate = phabConfig(env, { home, saved: next });
        } catch (error) {
          throw new InputError(error.message, fieldOf(error.message));
        }
        if (!candidate) {
          const src = phabSources(env, { home, saved: next });
          throw new InputError('Fill in the address and the Conduit token.', src.url ? 'token' : 'url');
        }
      }
      writeSaved(file, next);
      saved = next;
      broken = false;
      load();
      if (!candidate) return { connected: null };
      try {
        await check(candidate);
        return { connected: true };
      } catch (error) {
        return { connected: false, message: explain(error) };
      }
    },
  };
}
