import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { todayLocal } from '../shared/dates.js';
import { createApp } from './app.js';
import { backupDaily } from './backup.js';
import { openDb } from './db.js';
import { phabConfig } from './phab/config.js';

const PORT = 4817;
const URL = `http://localhost:${PORT}`;

process.umask(0o077); // Notes are private: new files are readable by this user only.
const dir = process.env.EM_SUITE_DATA || join(homedir(), 'Library', 'Application Support', 'EM-Suite');
mkdirSync(dir, { recursive: true, mode: 0o700 });

const db = openDb(join(dir, 'em-suite.db'));
let phab = null;
try {
  phab = phabConfig(process.env);
} catch (error) {
  console.error(error.message);
}
const server = createApp(db, { phab });

server.on('error', (error) => {
  if (error.code !== 'EADDRINUSE') throw error;
  console.error(`EM-Suite may already be running. Open ${URL}`);
  process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => {
  backupDaily(db, join(dir, 'backups'), todayLocal());
  console.log(`EM-Suite is running at ${URL}\nPress Ctrl+C to stop.`);
  if (phab) console.log(`Phabricator: ${phab.url}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close();
    server.closeAllConnections();
    db.close();
    process.exit(0);
  });
}
