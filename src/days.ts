/**
 * Days as people count them: calendar days on the wall clock (half an hour
 * before midnight, tomorrow is one day away), months that end on their own
 * last day, and short dates in the user's language. Shared by the countdown,
 * the "days without" counter and the upkeep list.
 */

export const DAY = 86_400_000;

/** Local midnight of the day of `ms`. */
export function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Local midnight of a `YYYY-MM-DD` (or of the day of an ISO date-time); null if it isn't a date. */
export function parseDay(date: string | undefined): number | null {
  const s = (date ?? '').trim();
  if (!s) return null;
  const at = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00`) : new Date(s);
  if (Number.isNaN(at.getTime())) return null;
  at.setHours(0, 0, 0, 0);
  return at.getTime();
}

/** Calendar days from the day of `from` to the day of `to` (negative when `to` is earlier); a summer-time change doesn't count. */
export function calendarDays(from: number, to: number): number {
  return Math.round((startOfDay(to) - startOfDay(from)) / DAY);
}

export type Unit = 'days' | 'weeks' | 'months' | 'years';
export const UNITS = ['days', 'weeks', 'months', 'years'] as const satisfies readonly Unit[];

/**
 * The day `n` units after the day of `ms` (its local midnight). Months and
 * years keep the day of the month, or the month's last day when it has no
 * such day: a month after 31 January is 28 (or 29) February.
 */
export function addPeriod(ms: number, n: number, unit: Unit): number {
  const d = new Date(startOfDay(ms));
  if (unit === 'days' || unit === 'weeks') {
    d.setDate(d.getDate() + n * (unit === 'weeks' ? 7 : 1));
    return d.getTime();
  }
  const months = n * (unit === 'years' ? 12 : 1);
  const day = d.getDate();
  const target = new Date(d.getFullYear(), d.getMonth() + months, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, last));
  return target.getTime();
}

/** Whole years from the day of `from` to the day of `to` when `to` is one of its anniversaries (29 February on the 28th otherwise); 0 when it isn't. */
export function anniversary(from: number, to: number): number {
  const a = new Date(from);
  const b = new Date(to);
  const years = b.getFullYear() - a.getFullYear();
  if (years < 1) return 0;
  const lastOfMonth = new Date(b.getFullYear(), a.getMonth() + 1, 0).getDate();
  return b.getMonth() === a.getMonth() && b.getDate() === Math.min(a.getDate(), lastOfMonth) ? years : 0;
}

// One formatter per language and kind, made once: a new Intl formatter on every paint grows the heap.
const formats = new Map<string, Intl.DateTimeFormat>();
function format(locale: string, year: boolean): Intl.DateTimeFormat {
  const key = `${locale}|${year ? 'y' : ''}`;
  let f = formats.get(key);
  if (!f) {
    const o: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) };
    try {
      f = new Intl.DateTimeFormat(locale, o);
    } catch {
      f = new Intl.DateTimeFormat('en', o);
    }
    formats.set(key, f);
  }
  return f;
}

const numbers = new Map<string, Intl.NumberFormat>();
/** A count written the language's way ("1,234", "1234" in Spanish, "1.234" in German). */
export function count(n: number, locale: string): string {
  if (Math.abs(n) < 1000) return String(n);
  let f = numbers.get(locale);
  if (!f) {
    try {
      f = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
    } catch {
      f = new Intl.NumberFormat('en', { maximumFractionDigits: 0 });
    }
    numbers.set(locale, f);
  }
  return f.format(n);
}

/** "12 Sep" ("12 sept", "12. Sept.", "9月12日"); with the year when it isn't this year's. */
export function shortDate(ms: number, locale: string, now: number): string {
  return format(locale, new Date(ms).getFullYear() !== new Date(now).getFullYear()).format(ms);
}
