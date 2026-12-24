// The calendar of the ECMAScript language specification's time values (https://tc39.es/ecma262/#sec-time-values-and-time-range),
// written out here because a check reads nothing of the time of day: its modules do not name the object that gives it
// (test/kept.test.ts). Times are whole seconds since the start of 1970, in UTC.

export type Calendar = { year: number; month: number; day: number; weekday: number; hour: number; minute: number; second: number };

const DAY = 86400;
const leap = (year: number): boolean => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
const monthDays = (year: number): number[] => [31, leap(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
// The day on which a year starts (the specification's DayFromYear).
const yearStart = (year: number): number => 365 * (year - 1970) + Math.floor((year - 1969) / 4) - Math.floor((year - 1901) / 100) + Math.floor((year - 1601) / 400);

// The seconds of a time written as YYYY-MM-DDTHH:MM:SS.
export function secondsOf(text: string): number {
  const [year, month, day, hour, minute, second] = text.split(/[-T:]/).map(Number);
  const before = monthDays(year).slice(0, month - 1).reduce((a, b) => a + b, 0);
  return (yearStart(year) + before + day - 1) * DAY + hour * 3600 + minute * 60 + second;
}

// The date and time of `seconds`, from 1970 on. Months and days count from 1, weekdays from Sunday, which is 0.
export function calendarOf(seconds: number): Calendar {
  const days = Math.floor(seconds / DAY);
  const time = seconds % DAY;
  let year = 1970;
  while (yearStart(year + 1) <= days) year++;
  let day = days - yearStart(year);
  let month = 1;
  for (const n of monthDays(year)) {
    if (day < n) break;
    day -= n;
    month++;
  }
  return { year, month, day: day + 1, weekday: (days + 4) % 7, hour: Math.floor(time / 3600), minute: Math.floor(time / 60) % 60, second: time % 60 };
}
