// Typed reads on top of the Conduit client. Every function here only reads.
import { conduit, searchAll, PhabError } from './conduit.js';

const MAX_DEPTH = 3;
const QUERY_CHUNK = 100;
const bad = () => new PhabError('Phabricator returned an unexpected answer.');
const iso = (seconds) => new Date(seconds * 1000).toISOString();

export async function readStatuses(config) {
  const r = await conduit(config, 'maniphest.querystatuses', {});
  if (!r || typeof r !== 'object' || !Array.isArray(r.openStatuses)
    || !r.statusMap || typeof r.statusMap !== 'object') throw bad();
  return Object.entries(r.statusMap).map(([value, name]) => ({
    value, name: String(name), open: r.openStatuses.includes(value),
  }));
}

export async function readMethods(config) {
  const r = await conduit(config, 'conduit.query', {});
  if (!r || typeof r !== 'object' || Array.isArray(r)) throw bad();
  return new Set(Object.keys(r));
}

async function readUserMap(config, constraints, key, value) {
  const out = new Map();
  for (const u of await searchAll(config, 'user.search', { constraints })) {
    const username = u?.fields?.username;
    if (typeof u?.phid !== 'string' || typeof username !== 'string') throw bad();
    out.set(...(key === 'username' ? [username, u.phid] : [u.phid, username]));
  }
  return out;
}

export async function readUsers(config, usernames) {
  if (!usernames.length) return new Map();
  return readUserMap(config, { usernames }, 'username');
}

export async function readUsersByPhid(config, phids) {
  if (!phids.length) return new Map();
  return readUserMap(config, { phids }, 'phid');
}

// A closed task without dateClosed falls back to modifiedOn.
function normalizeTask(t, openStatuses) {
  const f = t?.fields;
  if (!f || !Number.isInteger(t.id) || typeof t.phid !== 'string' || typeof f.name !== 'string'
    || typeof f.status?.value !== 'string' || !Number.isFinite(f.dateCreated) || !Number.isFinite(f.dateModified)) {
    throw bad();
  }
  const modifiedOn = iso(f.dateModified);
  const closed = !openStatuses.includes(f.status.value);
  let closedOn = null;
  if (Number.isFinite(f.dateClosed)) closedOn = iso(f.dateClosed);
  else if (closed) closedOn = modifiedOn;
  return {
    id: t.id,
    phid: t.phid,
    title: f.name,
    status: f.status.value,
    statusName: String(f.status.name ?? f.status.value),
    ownerPhid: typeof f.ownerPHID === 'string' ? f.ownerPHID : null,
    createdOn: iso(f.dateCreated),
    modifiedOn,
    closedOn,
  };
}

export async function readTasks(config, { ids = [], phids = [], openStatuses } = {}) {
  if (!Array.isArray(openStatuses)) throw new Error('readTasks needs openStatuses');
  if (!ids.length && !phids.length) return [];
  const constraints = {};
  if (ids.length) constraints.ids = ids;
  if (phids.length) constraints.phids = phids;
  const rows = await searchAll(config, 'maniphest.search', { constraints });
  return rows.map((t) => normalizeTask(t, openStatuses));
}

export async function readOpenAssigned(config, ownerPhids, openStatuses) {
  if (!ownerPhids.length) return [];
  const rows = await searchAll(config, 'maniphest.search', {
    constraints: { assigned: ownerPhids, statuses: openStatuses },
  });
  return rows.map((t) => normalizeTask(t, openStatuses));
}

// Direct children of each parent: Map<parentPhid, childPhid[]>.
async function childrenOf(config, parents, methods) {
  const out = new Map(parents.map((p) => [p, []]));
  if (methods.has('edge.search')) {
    const edges = await searchAll(config, 'edge.search', { sourcePHIDs: parents, types: ['task.subtask'] });
    for (const e of edges) {
      if (typeof e?.sourcePHID !== 'string' || typeof e?.destinationPHID !== 'string') throw bad();
      out.get(e.sourcePHID)?.push(e.destinationPHID);
    }
    return out;
  }
  for (let i = 0; i < parents.length; i += QUERY_CHUNK) {
    const chunk = parents.slice(i, i + QUERY_CHUNK);
    const r = await conduit(config, 'maniphest.query', { phids: chunk, limit: QUERY_CHUNK });
    if (!r || typeof r !== 'object') throw bad();
    for (const p of chunk) {
      const deps = Array.isArray(r) ? [] : r[p]?.dependsOnTaskPHIDs ?? [];
      if (!Array.isArray(deps)) throw bad();
      out.set(p, deps);
    }
  }
  return out;
}

async function walk(config, epic, methods) {
  const seen = new Set([epic]);
  const nodes = [];
  let level = [epic];
  for (let depth = 1; depth <= MAX_DEPTH && level.length; depth++) {
    const kids = await childrenOf(config, level, methods);
    const next = [];
    for (const parent of level) {
      const fresh = [];
      const all = kids.get(parent) ?? [];
      for (const c of all) {
        if (seen.has(c)) continue;
        seen.add(c);
        fresh.push(c);
      }
      // A node is a leaf only when it has no subtasks at all, seen or not.
      const self = nodes.find((n) => n.phid === parent);
      if (self) self.leaf = all.length === 0;
      for (const c of fresh) {
        nodes.push({ phid: c, depth, leaf: true });
        next.push(c);
      }
    }
    level = next;
  }
  return nodes;
}

export async function readTree(config, epicPhids, methods) {
  const out = new Map();
  for (const epic of epicPhids) out.set(epic, await walk(config, epic, methods));
  return out;
}
