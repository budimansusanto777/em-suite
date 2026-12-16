/** The mockup's data on 2026-12-15, in the shape of GET /api/state. Fresh copy on every call. */
export function sampleState() {
  let stepId = 100;
  const steps = (...texts) => texts.map((t) => ({ id: stepId++, text: t.replace('+', ''), done: t.startsWith('+') }));
  const item = (o) => ({
    okrId: null, title: '', description: '', currentEnd: o.plannedEnd, doneOn: null, doneReported: false, phabTask: null, priority: o.okrId ? 'medium' : null, result: '', steps: [], history: [], holds: [], ...o,
  });
  return {
    engineers: [1, 2, 3].map((id) => ({ id, name: `Engineer ${'ABC'[id - 1]}`, active: true })),
    semesters: [
      { id: 1, name: 'Semester 2 2026', start: '2026-07-01', end: '2026-12-31' },
      { id: 2, name: 'Semester 1 2027', start: '2027-01-01', end: '2027-06-30' },
    ],
    types: [
      { id: 1, name: 'OKR', color: '#0f5c4d', away: false, builtin: true },
      { id: 2, name: 'Adhoc', color: '#d39a2d', away: false, builtin: false },
      { id: 3, name: 'Cuti', color: '#66788a', away: true, builtin: false },
    ],
    okrs: ['Percepat approval', 'Notifikasi jatuh tempo', 'Dashboard tim', 'Rapikan alert', 'Migrasi cron lama', 'Dokumentasi API']
      .map((name, n) => ({ id: n + 1, code: `OKR-${n + 1}`, name, semesterId: n === 5 ? 2 : 1 })),
    items: [
      item({ id: 6, typeId: 1, okrId: 3, title: 'Halaman status layanan', engineerId: 3, start: '2026-11-30', plannedEnd: '2026-12-16', estimate: 13, phabTask: 'T4', steps: steps('+Pilih metrik', '+Buat halaman', 'Minta masukan tim') }),
      item({
        id: 1, typeId: 1, okrId: 1, title: 'Ubah alur approval', engineerId: 1, start: '2026-12-01', plannedEnd: '2026-12-11', currentEnd: '2026-12-18', estimate: 9, phabTask: 'T1',
        description: 'Kurangi langkah manual.', steps: steps('+Petakan alur sekarang', '+Ubah validasi', 'Uji di staging', 'Rilis'),
        history: [{ id: 1, from: '2026-12-11', to: '2026-12-18', reason: 'Tergeser Adhoc: Perbaiki laporan harian', causeItemId: 2, causeAway: false, causeHold: 0, createdAt: '2026-12-08T03:00:00.000Z', cancelled: false }],
      }),
      item({ id: 2, typeId: 2, title: 'Perbaiki laporan harian', engineerId: 1, start: '2026-12-07', plannedEnd: '2026-12-11', estimate: 5, doneOn: '2026-12-11', phabTask: 'T2', steps: steps('+Cari penyebab', '+Perbaiki query') }),
      item({ id: 4, typeId: 1, okrId: 2, title: 'Jadwal pengiriman', engineerId: 2, start: '2026-12-07', plannedEnd: '2026-12-23', estimate: 11, steps: steps('+Tentukan jadwal kirim', 'Buat template pesan', 'Uji pengiriman') }),
      item({ id: 5, typeId: 2, title: 'Bantu audit data', engineerId: 2, start: '2026-12-09', plannedEnd: '2026-12-14', estimate: 4, phabTask: 'T3', steps: steps('+Kumpulkan data', 'Cek hasil') }),
      item({ id: 10, typeId: 1, okrId: 1, title: 'Halaman approval', engineerId: 3, start: '2026-12-14', plannedEnd: '2026-12-18', estimate: 5, steps: steps('+Buat tampilan', 'Sambungkan data', 'Uji di staging') }),
      item({ id: 3, typeId: 1, okrId: 4, title: 'Bersihkan alert lama', engineerId: 1, start: '2026-12-21', plannedEnd: '2027-01-08', estimate: 15 }),
      item({ id: 9, typeId: 3, engineerId: 2, start: '2026-12-21', plannedEnd: '2026-12-22', estimate: 2 }),
    ],
    meetings: [
      { id: 1, engineerId: 1, date: '2026-12-01', note: '', closed: true, topics: [] },
      { id: 2, engineerId: 1, date: '2026-12-08', note: 'Approval tertahan.', closed: true, topics: [{ itemId: 1, label: 'OKR-1: Ubah alur approval', outcome: 'late', progress: 25, used: 67 }] },
      { id: 4, engineerId: 2, date: '2026-12-10', note: '', closed: true, topics: [] },
      { id: 3, engineerId: 1, date: '2026-12-15', note: '', closed: false, topics: [] },
      { id: 5, engineerId: 2, date: '2026-12-17', note: '', closed: false, topics: [] },
      { id: 6, engineerId: 3, date: '2026-12-18', note: '', closed: false, topics: [] },
    ],
    actions: [
      { id: 1, engineerId: 1, text: 'Tulis langkah rilis approval', fromMeetingId: 1, doneMeetingId: null },
      { id: 2, engineerId: 1, text: 'Review desain API approval', fromMeetingId: 2, doneMeetingId: null },
      { id: 3, engineerId: 1, text: 'Minta akses staging', fromMeetingId: 1, doneMeetingId: 2 },
      { id: 4, engineerId: 2, text: 'Buat task Phabricator untuk OKR-2', fromMeetingId: 4, doneMeetingId: null },
    ].map((a) => ({ due: null, itemId: null, ...a })),
    followUps: [],
  };
}

/** The item, put on hold by hand since 9 December. */
export const hold = (item, kind, reason = 'Tunggu vendor') => Object.assign(item, { holds: [{ id: 1, kind, reason, from: '2026-12-09', to: null }] });

export const TODAY = '2026-12-15';

export const emptyState = () => ({ ...sampleState(), engineers: [], semesters: [], okrs: [], items: [], meetings: [], actions: [], followUps: [] });

/** Project 1 finished its slip because of leave only. */
export function leaveShifted() {
  const state = sampleState();
  Object.assign(state.items.find((i) => i.id === 1), {
    start: '2026-12-07', plannedEnd: '2026-12-18', currentEnd: '2026-12-22', estimate: 10,
    history: [{ id: 1, from: '2026-12-18', to: '2026-12-22', reason: 'Tergeser Cuti', causeItemId: 20, causeAway: true, causeHold: 0, createdAt: '2026-12-10T03:00:00.000Z', cancelled: false }],
  });
  state.items.push({
    id: 20, typeId: 3, okrId: null, title: '', description: '', engineerId: 1, start: '2026-12-14', plannedEnd: '2026-12-15', currentEnd: '2026-12-15',
    estimate: 2, doneOn: null, doneReported: false, phabTask: null, priority: null, result: '', steps: [], history: [], holds: [],
  });
  return state;
}
