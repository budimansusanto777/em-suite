// In-process fake Conduit server for tests. Binds 127.0.0.1 on a random port.
import http from 'node:http';
import { ALLOWED } from '../server/phab/conduit.js';

const TOKEN = 'test-token-not-real';

export const DEFAULT_STATUSES = {
  openStatuses: ['open', 'inprogress'],
  closedStatuses: { 1: 'resolved', 2: 'wontfix', 3: 'invalid', 4: 'done' },
  statusMap: {
    open: 'Open', inprogress: 'In Progress', resolved: 'Resolved', wontfix: 'Wontfix', invalid: 'Invalid', done: 'Done',
  },
};

export async function startFakePhab({ users = [], tasks = [], statuses = DEFAULT_STATUSES, methods = null } = {}) {
  const taskList = tasks.map((t) => ({
    status: 'open', owner: null, parent: null, closed: null, ...t, phid: `PHID-TASK-${t.id}`,
  }));
  const phidOf = (id) => `PHID-TASK-${id}`;
  const calls = [];
  let mode = null;
  // In 'pause' mode answers wait here until the mode changes.
  const paused = [];
  const sockets = new Set();
  const nameOf = (s) => statuses.statusMap?.[s] ?? s;
  const listed = methods ?? [...ALLOWED];

  const page = (items, params) => {
    const limit = params.limit || 100;
    const start = Number(params.after) || 0;
    const end = start + limit;
    return { data: items.slice(start, end), cursor: { limit, after: end < items.length ? String(end) : null, before: null } };
  };
  const has = (list, v) => !Array.isArray(list) || list.includes(v);

  const handlers = {
    'conduit.query': () => Object.fromEntries(listed.map((m) => [m, { description: m }])),
    'maniphest.querystatuses': () => statuses,
    'user.search': (p) => {
      const c = p.constraints ?? {};
      return page(users
        .filter((u) => has(c.usernames, u.username) && has(c.phids, u.phid))
        .map((u) => ({ id: 1, type: 'USER', phid: u.phid, fields: { username: u.username } })), p);
    },
    'maniphest.search': (p) => {
      const c = p.constraints ?? {};
      return page(taskList
        .filter((t) => has(c.ids, t.id) && has(c.phids, t.phid) && has(c.statuses, t.status)
          && (!Array.isArray(c.assigned) || (t.owner !== null && c.assigned.includes(t.owner))))
        .map((t) => ({
          id: t.id, phid: t.phid, type: 'TASK',
          fields: {
            name: t.title,
            status: { value: t.status, name: nameOf(t.status) },
            ownerPHID: t.owner,
            dateCreated: t.created,
            dateModified: t.modified,
            dateClosed: t.closed,
          },
        })), p);
    },
    'edge.search': (p) => page(taskList
      .filter((t) => t.parent !== null && has(p.sourcePHIDs, phidOf(t.parent)) && has(p.destinationPHIDs, t.phid)
        && has(p.types, 'task.subtask'))
      .map((t) => ({ sourcePHID: phidOf(t.parent), edgeType: 'task.subtask', destinationPHID: t.phid })), p),
    'maniphest.query': (p) => Object.fromEntries(taskList
      .filter((t) => has(p.phids, t.phid) && has(p.ids, t.id))
      .map((t) => [t.phid, {
        id: String(t.id), phid: t.phid,
        dependsOnTaskPHIDs: taskList.filter((k) => k.parent === t.id).map((k) => k.phid),
      }])),
  };

  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      if (mode === 'hang') return;
      if (mode === 'pause') {
        paused.push(answer);
        return;
      }
      answer();
    });
    function answer() {
      const method = (req.url ?? '').replace(/^\/api\//, '');
      let params = {};
      try { params = JSON.parse(new URLSearchParams(raw).get('params') ?? '{}'); } catch { /* keep empty */ }
      const token = params.__conduit__?.token;
      delete params.__conduit__;
      calls.push({ method, params, url: req.url });
      const reply = (body) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)); };
      if (mode === 'error') return reply({ result: null, error_code: 'ERR-FAKE', error_info: 'Fake failure.' });
      if (token !== TOKEN) return reply({ result: null, error_code: 'ERR-INVALID-AUTH', error_info: 'API token is invalid.' });
      const handler = handlers[method];
      if (!handler) return reply({ result: null, error_code: 'ERR-BAD-METHOD', error_info: `Unknown method ${method}.` });
      reply({ result: handler(params), error_code: null, error_info: null });
    }
  });
  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  return {
    url: `http://127.0.0.1:${server.address().port}`,
    calls,
    paused,
    fail(m) {
      mode = m;
      if (m !== 'pause') paused.splice(0).forEach((answer) => answer());
    },
    async close() {
      for (const s of sockets) s.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
