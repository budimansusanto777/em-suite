# Dashboard and project status: implementation plan

**Goal:** Blocked and Deprio on work items, and a Dashboard page with charts.
**Spec:** `docs/superpowers/specs/2026-12-16-dashboard-status-design.md`. **Mockup:** `mockup/dashboard.html`.
**Execution:** in one session, test first, one fresh review of the whole branch at the end.

## Constraints

- No dependencies. Pages stay pure functions `(state, view, today)` to HTML.
- The owner's database already holds real data: copy it before upgrading, upgrade in one transaction, never change old rows.
- Work in a worktree. The running app serves files from the main checkout.

## Data

`holds(id, item_id, kind 'blocked'|'deprio', reason, from_date, to_date)`, at most one open row per item. A hold covers `from_date` up to the day before `to_date`.
`history.cause_hold`: weekdays of that move excused by a deprio. `topics.status`: status label frozen when a meeting closes.
State: `item.holds [{ id, kind, reason, from, to }]`, `history[].causeHold`, `topics[].status`.

## Tasks

1. **Storage** (`server/db.js`, `server/state.js`): ordered migrations. An existing file is copied to `backups/sebelum-versi-2-<time>.db` first. A database newer than the app is refused.
2. **Command** (`server/schedule.js`): `setStatus(db, { id, kind, reason, to }, today)`. Reason required for a hold. Leaving Deprio requires a target that is today or later, or the unchanged one. A hold opened and closed on one day leaves no trace. `finishItem` leaves the hold, so reopening restores it. Undoing the move that ended a deprio reopens that deprio (`history.hold_id`). `setTarget`, `cancelTarget` and pushes refuse a Deprio item.
3. **Calculation** (`shared/calc.js`): `openHold`, `isDeprio`, `statusOf`, `STATUSES`; `actualDays` skips deprio days; `shift` returns `held`; `condition` returns `Deprio`; `okrCondition` and `okrProgress` leave Deprio out.
4. **Existing pages**: status form, item detail, 1 on 1, Timeline, OKR, Laporan.
5. **Dashboard** (`public/js/pages/dashboard.js`): percent, status ring, bars per engineer, filters, list. Five menu items fit a 390px screen.

## Review focus

- Upgrading a real version 1 file, also when interrupted or run twice.
- Lateness from before a deprio must stay visible after it ends.
- Finishing an item that is still Deprio must not count the pause as late.
- Deprio then Blocked then automatic, all on one day.
- A filter that points at a deleted semester or engineer.
