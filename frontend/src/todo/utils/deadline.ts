import dayjs, { type Dayjs } from 'dayjs';
import calendar from 'dayjs/plugin/calendar';
import relativeTime from 'dayjs/plugin/relativeTime';

dayjs.extend(calendar);
dayjs.extend(relativeTime);

/** Human label: "Today 17:00", "Tomorrow", "Friday", "Last Monday", "12 Nov", "12 Nov 2027". */
export function formatDeadline(iso: string, hasTime: boolean): string {
  const time = hasTime ? ' HH:mm' : '';
  return dayjs(iso).calendar(null, {
    sameDay: `[Today]${time}`,
    nextDay: `[Tomorrow]${time}`,
    lastDay: `[Yesterday]${time}`,
    nextWeek: `dddd${time}`,
    lastWeek: `[Last] dddd${time}`,
    sameElse(this: Dayjs, now: Dayjs) {
      return this.format(this.year() === now.year() ? `D MMM${time}` : `D MMM YYYY${time}`);
    },
  });
}

/** Tooltip text: full date plus a relative hint ("in 3 days"). */
export function deadlineTooltip(iso: string, hasTime: boolean): string {
  const d = dayjs(iso);
  return `${d.format(hasTime ? 'ddd, D MMM YYYY HH:mm' : 'ddd, D MMM YYYY')} · ${d.fromNow()}`;
}

export const isOverdue = (iso: string | null, completed: boolean) =>
  !!iso && !completed && dayjs(iso).isBefore(dayjs());

/** An all-day deadline is stored as the last second of that local day. */
export const allDayDeadline = (day: Dayjs) => day.endOf('day').second(59).millisecond(0);

/** Keep the deadline's time (or all-day) but move it to another day. */
export function moveDeadlineToDay(iso: string | null, hasTime: boolean, day: Dayjs): string {
  if (!iso || !hasTime) return allDayDeadline(day).toISOString();
  const current = dayjs(iso);
  return day.hour(current.hour()).minute(current.minute()).second(0).millisecond(0).toISOString();
}
