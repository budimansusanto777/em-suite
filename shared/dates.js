const DAY = 864e5;
const parse = (date) => new Date(`${date}T00:00:00Z`);
export const isWeekday = (date) => parse(date).getUTCDay() % 6 !== 0;

export const addDays = (date, n) => new Date(parse(date).getTime() + n * DAY).toISOString().slice(0, 10);

export const diffDays = (from, to) => Math.round((parse(to) - parse(from)) / DAY);

/** Monday to Friday after `from`, up to and including `to`. */
export function weekdaysAfter(from, to) {
  let n = 0;
  for (let day = addDays(from, 1); day <= to; day = addDays(day, 1)) if (isWeekday(day)) n++;
  return n;
}

export function addWeekdays(date, n) {
  let day = date;
  while (n > 0) {
    day = addDays(day, 1);
    if (isWeekday(day)) n--;
  }
  return day;
}

export const mondayOf = (date) => addDays(date, -((parse(date).getUTCDay() + 6) % 7));

/** A week later, or the first such weekday after today when the meeting was closed late. */
export function nextMeetingDate(held, today) {
  let next = addDays(held, 7);
  while (next <= today) next = addDays(next, 7);
  return next;
}

export function todayLocal(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

