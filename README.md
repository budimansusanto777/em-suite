# EM-Suite

A local web app for one engineering lead: a timeline per engineer, OKR progress, weekly 1 on 1s, and a report of estimates against actuals. The app only opens on this laptop and sends no data anywhere.

**Do not put customer data in it.** 1 on 1 notes also hold employees' personal data, so do not share the database file or its backups.

## Running

Needs Node 24 or later. There are no packages to install.

```bash
npm start
```

Open http://localhost:4817. Press `Ctrl+C` in the terminal to stop.

## First time

1. Open **Settings** at the top right, choose **Engineer**, and fill in each name and the date of their first 1 on 1.
2. In the same menu, choose **Semester** and fill in its start and end dates.
3. On the OKR page, add the OKRs one by one. An OKR code must be unique, also across semesters.
4. Schedule projects: click or drag across dates in an engineer's row, or choose **Add project** on the OKR page. One OKR can have several projects with different engineers.

## Reading the bars

Bars read the same way on every page. The thick vertical line is today, and the grey columns are weekends.

- The fill of a bar is progress, not dates. If the fill stops well before today's line, the project is behind.
- Red hatching is days past the original plan. Grey vertical hatching is a delay caused by leave or deprio.
- Black hatching means blocked, a dashed line means deprio, and a faded bar means done.

The **Dark mode** switch under **Settings** at the top right changes the theme. The choice is remembered in that browser.

## Every week

1. Open the **1 on 1** page and choose the engineer.
2. Tick the steps that are done, then choose an outcome for each piece of work:
   - **On track**: discussed, nothing changed.
   - **Slipped**: fill in the new target, with a reason or the schedule that pushed it back.
   - **Done**: fill in the date it was done.
3. Tick the action items that are finished and add new ones. Notes save on their own.
4. Choose **Finish 1 on 1**. Open action items carry over to the next meeting. A closed meeting cannot be changed.

Adhoc work and leave are added from the Timeline. When one pushes back a project, choose that project under **Pushes back project** so the cause is recorded.

## Project priority

Every project has a priority: **High**, **Normal**, or **Low**. Normal is the default. Change it with **Edit details** in the work detail. On the OKR and Dashboard pages, High projects show first in their group. On the OKR page, finished projects always show last. Priority does not affect progress or condition.

## Project status

Status follows the dates: **Not started**, **Ongoing**, then **Done**. Two other statuses are set by hand with **Change status**, in the work detail or on the 1 on 1 page, and need a reason:

- **Blocked**: held up by someone else. The target still counts, so the project can still fall behind or slip.
- **Deprio**: put off on purpose. The project is left out of progress, behind, and slipped. Its target cannot change until it resumes.

When a deprio project resumes, fill in its new target. The delay is recorded as deprio, not as slipped. Lateness from before the deprio still counts. If the new target is wrong, choose **Undo last change** in the work detail: the project goes back to deprio and can be resumed again with the right target.

## Follow Up

The **Follow Up** page gathers everything that needs following up, with engineers or with anyone else. Choose **Add follow up**, then fill in who it is for. The due date and project are optional. The list can be grouped by due date or by person. A ticked row stays in sight until the view changes.

1 on 1 action items show here too and can get a due date and a project. Ticking one records it as done in the open 1 on 1. Once that 1 on 1 is closed, the action item cannot change.

Follow ups that belong to a project also show in that project's detail.

## Project results

When you mark a project done, fill in **Result** with what changed because of it. It can stay empty and be filled in later with **Add result**. The result shows in the project detail, on the OKR page, and in the Report. Adhoc work has no result.

## Dashboard

The Dashboard sums up OKR projects per semester and per engineer. Adhoc work is not counted. Projects that need attention show at the top with their cause. Click a status button, such as **Blocked**, to filter the list of all projects below it. Click it again to clear the filter.

## Report

The Report updates as soon as the semester, dates, or engineer change.

## Conditions

Progress is counted from the checklist. Time used is the workdays that have passed divided by the estimate.

| Condition | Meaning |
|---|---|
| Slipped | The target has passed, or moved back from the original plan for a reason other than leave or deprio |
| Behind | Time used is at least 20 points ahead of progress |
| No checklist | Started, but progress cannot be counted |
| On track | Running to plan |
| Not started | The start date is after today |
| Deprio | Put off on purpose, so not counted |
| Done | Has a done date |

An OKR takes the condition of its worst project. Deprio projects are ignored while another project is still running. A target that moved because of leave or deprio gets a note, but does not count as Slipped.

Workdays are Monday to Friday. Public holidays are not known to the app, so record them as Leave for each engineer.

## Phabricator (optional)

EM-Suite can read your engineers' tasks from Phabricator. It only reads. It never creates, edits or comments on anything there.

A project linked to an epic gets a checklist of the subtasks assigned to its engineer. A step counts as done when it is Resolved in Phabricator, or when you tick it in EM-Suite because the ticket was not closed yet. A tick stays in EM-Suite and belongs to that project: if the task moves to another engineer, it arrives on their project unticked.

Turn it on under **Settings, Phabricator** at the top right. While it is off, nothing about Phabricator shows anywhere and the app never contacts it. Turning it off keeps linked epics, usernames, added tasks and ticks, and they come back when it is turned on again.

The dialog needs an address and a Conduit token (create one in Phabricator under Settings, then Conduit API Tokens). Save checks that Phabricator answers. What you type is kept in `phabricator.json` next to the database, readable by your user only. It is never stored in the database and never copied into backups. The token is never shown again: leave its field empty to keep it, or type a new one to replace it.

If you already use `arc`, leave the fields empty: the address, token and client certificate then come from `~/.arcrc`. When `~/.arcrc` lists several hosts, `config.default` picks one, or type the address to choose.

Some Phabricator servers sit behind a sign-in proxy that only lets a request through with a client certificate. `arc` builds that support this read `https.user-cert` and `https.user-key` from `~/.arcrc`, and the app uses the same two files for the same host. To use other files, fill in the certificate and key in the dialog.

The environment can set the same values, and they win over the dialog and `~/.arcrc`:

```bash
PHABRICATOR_URL=https://your-phabricator PHABRICATOR_TOKEN=<token> PHABRICATOR_CERT=<path> PHABRICATOR_KEY=<path> npm start
```

Until you choose in the dialog, the feature is on when both `PHABRICATOR_URL` and `PHABRICATOR_TOKEN` are set, and off otherwise, even with a `~/.arcrc`. At start the app prints the address, where the settings came from and the certificate path, then whether Phabricator answered. It never prints the token or the key.

## Data and backups

All data lives in `~/Library/Application Support/EM-Suite/`:

- `em-suite.db` is the database.
- `phabricator.json` holds the Phabricator settings and token, if you saved any. It is not in the backups.
- `backups/` holds daily copies. A backup is made when the app starts, and the last 14 are kept. An app left running for days makes no new backup.
- `backups/before-version-….db` is made right before the database is upgraded to a new version, for example version 3 for priority and version 4 for follow ups and project results. These files are never deleted. Older copies are named `sebelum-versi-….db`.

### Restoring a backup

1. Stop the app with `Ctrl+C`.
2. Go to the data folder:

   ```bash
   cd ~/Library/Application\ Support/EM-Suite
   ```

3. Move the current database into a new dated folder first. If this step fails, stop here:

   ```bash
   d="before-restore-$(date +%Y%m%d-%H%M%S)" && mkdir "$d" && mv em-suite.db* "$d"/
   ```

4. Copy the backup you chose. Change the date. This command does not overwrite a database that is still there:

   ```bash
   cp -n backups/em-suite-2026-12-15.db em-suite.db
   ```

5. Start the app again with `npm start` from the EM-Suite folder.

## Development

```bash
npm test
```

Tests use a temporary folder and never touch the real data. To try the app with separate data, run `EM_SUITE_DATA=/another/folder npm start`.
