/** Runs the real main.js against the real server, with a stand-in for the few DOM features it uses. */
import test, { after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { saveEngineers } from '../server/catalog.js';
import { openDb } from '../server/db.js';
import { readState } from '../server/state.js';

mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 15, 9) });

const db = openDb(':memory:');
saveEngineers(db, { list: ['A', 'B'].map((name) => ({ name, active: true, meetingDate: '2026-12-15' })) });
const server = createApp(db);
await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
after(() => { server.close(); server.closeAllConnections(); });

const base = `http://127.0.0.1:${server.address().port}`, realFetch = fetch;
globalThis.fetch = (path, options = {}) => realFetch(base + path, { ...options, headers: { ...options.headers, Origin: base } });

const listeners = {};
const listen = (type, fn) => (listeners[type] ??= []).push(fn);
function element(props = {}) {
  return {
    dataset: {}, style: {}, innerHTML: '', textContent: '', validity: '', found: {}, ancestors: {},
    querySelector(s) { return this.found[s] ?? null; }, querySelectorAll: () => [], closest(s) { return this.ancestors[s] ?? null; },
    contains: () => false, matches: () => false, setCustomValidity(text) { this.validity = text; },
    addEventListener() {}, insertAdjacentHTML() {}, remove() {}, append() {}, focus() {}, reportValidity() {}, scrollIntoView() {}, ...props,
  };
}
const page = { '#app': element(), '#dlg': element(), '#notice': element(), '#nav': element(), '#noteStatus': element(), '#theme': element() };
globalThis.document = {
  body: {}, documentElement: element(), activeElement: null, visibilityState: 'visible', querySelector: (s) => page[s] ?? null, createElement: () => element(), addEventListener: listen,
};
globalThis.addEventListener = (type, fn) => listen(`window ${type}`, fn);
globalThis.scrollTo = () => {};
let hash = '';
globalThis.location = {
  get hash() { return hash; },
  set hash(to) {
    if (hash === `#${to}`) return;
    hash = `#${to}`;
    setTimeout(() => listeners['window hashchange'].forEach((fn) => fn()));
  },
};
const saved = new Map();
globalThis.localStorage = { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) };
/** What a click on a menu link does. */
const visit = (id) => { location.hash = id; return settle(); };
globalThis.FormData = class { constructor(form) { return new Map(Object.entries(form.values)); } };

const settle = () => new Promise((resolve) => { setTimeout(resolve, 60); });
async function fire(type, event = {}) {
  for (const fn of listeners[type] ?? []) fn({ preventDefault() {}, ...event });
  await settle();
}
function click(act, v, detail = 1) {
  const button = element({ dataset: { act, v } });
  button.ancestors['[data-act]'] = button;
  return fire('click', { target: button, detail });
}
const typeNote = (id, value) => fire('input', { target: element({ id: 'note', value, dataset: { v: String(id) } }) });
const html = () => page['#app'].innerHTML;
const meetings = (engineerId) => readState(db).meetings.filter((m) => m.engineerId === engineerId);
const otherTab = (name, args) => fetch('/api/command', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, args }) });

await import('../public/js/main.js');
await settle();

test('the menu holds links, and the page follows the address', async () => {
  const menu = page['#nav'];
  assert.match(menu.innerHTML, /<a href="#timeline" aria-current="page">Timeline<\/a>/);
  assert.deepEqual([...menu.innerHTML.matchAll(/>([^<]+)<\/a>/g)].map((m) => m[1]), ['Timeline', 'Dashboard', 'OKR', '1 on 1', 'Follow Up', 'Report']);
  await visit('okr');
  assert.match(html(), /<h1>No OKRs yet<\/h1>/);
  assert.match(menu.innerHTML, /<a href="#okr" aria-current="page">/);
  assert.doesNotMatch(menu.innerHTML, /<a href="#timeline" aria-current/);
  await visit('not-found');
  assert.match(html(), /No work scheduled yet/);
});

test('the theme switches and is remembered', async () => {
  const root = document.documentElement;
  assert.equal(page['#theme'].textContent, 'Dark mode');
  await click('theme');
  assert.deepEqual([root.dataset.theme, saved.get('theme'), page['#theme'].textContent], ['dark', 'dark', 'Light mode']);
  await click('theme');
  assert.deepEqual([root.dataset.theme, saved.get('theme'), page['#theme'].textContent], ['light', 'light', 'Dark mode']);
});

test('changing one field clears the error on another field in the same form', async () => {
  const reason = element({ name: 'reason' }), cause = element({ name: 'causeItemId' });
  const form = element({ dataset: { form: 'target', id: '1' }, values: { to: '2026-12-22', reason: '', causeItemId: '' }, elements: [cause, reason] });
  reason.validity = 'Enter a reason or choose the schedule that pushed it back.';
  cause.form = reason.form = form;
  await fire('input', { target: cause });
  assert.equal(reason.validity, '');
});

test('the report follows today until a range is chosen', async () => {
  const range = () => [...html().matchAll(/name="(?:from|to)" value="(.*?)"/g)].map((m) => m[1]);
  await visit('report');
  assert.deepEqual(range(), ['2026-12-02', '2026-12-15']);
  mock.timers.setTime(new Date(2026, 11, 18, 9).getTime());
  await fire('window focus');
  assert.deepEqual(range(), ['2026-12-05', '2026-12-18']);

  const form = (values) => element({ dataset: { form: 'range' }, values, found: { 'button:not([type=button])': element() } });
  await fire('submit', { target: form({ from: '2026-12-05', to: '2026-12-18', engineerId: '1' }) });
  mock.timers.setTime(new Date(2026, 11, 19, 9).getTime());
  await fire('visibilitychange');
  assert.deepEqual(range(), ['2026-12-06', '2026-12-19']);

  await fire('submit', { target: form({ from: '2026-12-01', to: '2026-12-10', engineerId: '' }) });
  await fire('visibilitychange');
  assert.deepEqual(range(), ['2026-12-01', '2026-12-10']);
  mock.timers.setTime(new Date(2026, 11, 15, 9).getTime());
});

test('the 1 on 1 page refreshes even while the action item field is in use', async () => {
  await click('meet', '1');
  document.activeElement = element({ id: 'newAction', matches: () => true });
  await otherTab('addAction', { engineerId: 1, text: 'From another tab' });
  await fire('visibilitychange');
  document.activeElement = null;
  assert.match(html(), /From another tab/);
});

test('a note for a meeting closed in another tab moves to the next meeting', async () => {
  const [{ id }] = meetings(1);
  await click('meet', '1');
  await otherTab('closeMeeting', { id });
  await typeNote(id, 'very important');
  await fire('focusout', { target: element({ id: 'note' }) });
  assert.equal(meetings(1).at(-1).note, 'very important');
  assert.match(html(), /very important/);
  assert.match(page['#notice'].textContent, /moved/);
  const other = meetings(2)[0].id;
  await click('meet', '2');
  await click('closeMeeting', String(other));
  assert.equal(meetings(2)[0].closed, true);
});

test('a double click closes only one meeting', async () => {
  const before = meetings(2).length;
  await click('closeMeeting', String(meetings(2).at(-1).id), 2);
  assert.equal(meetings(2).length, before);
});

test('a ticked follow up stays visible until the page changes', async () => {
  await otherTab('saveFollowUp', { text: 'Ask about scope', person: 'PM', due: '', itemId: null });
  await fire('visibilitychange');
  await visit('follow');
  assert.match(html(), /Ask about scope/);
  const box = element({ dataset: { act: 'tickFollow', v: 'f1' }, checked: true });
  box.ancestors['[data-act]'] = box;
  await fire('click', { target: box, detail: 1 });
  assert.equal(readState(db).followUps[0].doneOn, '2026-12-15');
  assert.match(html(), /data-v="f1" checked/);
  await visit('okr');
  await visit('follow');
  assert.doesNotMatch(html(), /Ask about scope/);
  await click('followStatus', 'done');
  assert.match(html(), /Ask about scope/);
});

test('the follow up and action item forms send the right values', async () => {
  const submit = (form, id, values) => fire('submit', { target: element({ dataset: { form, id }, values, found: { 'button:not([type=button])': element() } }) });
  await submit('followUp', '1', { text: 'Ask again', person: 'QA', due: '2026-12-18', itemId: '' });
  const [saved] = readState(db).followUps;
  assert.deepEqual([saved.text, saved.person, saved.due, saved.itemId], ['Ask again', 'QA', '2026-12-18', null]);
  await submit('actionItem', String(readState(db).actions[0].id), { text: 'From another tab', due: '2026-12-19', itemId: '' });
  assert.equal(readState(db).actions[0].due, '2026-12-19');
});
