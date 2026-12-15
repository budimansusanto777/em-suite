import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const KEEP = 14;
const NAME = /^em-suite-\d{4}-\d{2}-\d{2}\.db$/;

/** Copies the database once a day and keeps the newest 14 copies. Returns the new path, or null. */
export function backupDaily(db, dir, today) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, `em-suite-${today}.db`);
  if (existsSync(path)) return null;
  const partial = `${path}.partial`;
  rmSync(partial, { force: true });
  db.prepare('VACUUM INTO ?').run(partial);
  renameSync(partial, path);
  const old = readdirSync(dir).filter((f) => NAME.test(f)).sort().slice(0, -KEEP);
  for (const file of old) rmSync(join(dir, file));
  return path;
}
