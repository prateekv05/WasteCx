/** District-local calendar rules on "YYYY-MM-DD" strings. Pure: no clock, no timezone. */

function parse(date: string): Date {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : undefined;
  // The round trip rejects dates JavaScript would roll over, such as Feb 30.
  if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== date) {
    throw new Error(`Not a calendar date: "${date}"`);
  }
  return d;
}

export function addDays(date: string, days: number): string {
  const d = parse(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 1 = Monday ... 7 = Sunday (matches services.weekdays). */
export function isoWeekday(date: string): number {
  return parse(date).getUTCDay() || 7;
}

/**
 * docs/BUSINESS_RULES.md "Holiday shift": a Monday-Friday holiday moves that weekday and the
 * rest of the week one day later; a Saturday pickup moves to the next Monday.
 */
export function shiftForHolidays(date: string, holidays: readonly string[]): string {
  const weekday = isoWeekday(date);
  const monday = addDays(date, 1 - weekday);
  const shifted = holidays.some((h) => {
    const holidayWeekday = isoWeekday(h);
    return (
      holidayWeekday <= 5 && addDays(h, 1 - holidayWeekday) === monday && holidayWeekday <= weekday
    );
  });
  if (!shifted) return date;
  return addDays(date, weekday === 6 ? 2 : 1);
}
