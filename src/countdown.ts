/**
 * Countdown: the days left until what matters (an exam, the holidays, a
 * deadline, a birthday). A port of MMM-Countdown with several dates instead
 * of one: the nearest come first, past ones disappear on their own and
 * yearly ones come back. A date that still matters once it has passed (a
 * move, the day you quit smoking) can count the days since instead: in
 * whole years on its anniversaries, highlighted every hundred days.
 */
import { defineWidget, drawEmpty, drawMore, listOptions, localize, t, type Localized, type PluralForms } from '@kiosko/sdk';
import { flow, isBar, isColumn } from './columns.ts';
import { anniversary, count, parseDay } from './days.ts';
import { fit, line } from './draw.ts';
import { clamp, dayOffset } from './util.ts';

export interface CountdownEvent {
  name: string;
  /** `YYYY-MM-DD` (or an ISO date-time), local time. */
  date: string;
  /** Comes back every year on the same day (birthdays, anniversaries): the year of `date` doesn't matter. */
  yearly?: boolean;
  /** Once past, count the days since instead of hiding it. */
  showDaysSince?: boolean;
}

const DAY = 86_400_000;

/**
 * Whole days from today to that date, counted in local calendar days. A
 * yearly date counts to its next return, today included; 29 February falls
 * on the 28th in the other years.
 */
export function daysUntil(date: string, now: number, yearly = false): number | null {
  const day = parseDay(date);
  if (day === null) return null;
  const at = new Date(day);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  if (yearly) {
    const on = (year: number) => new Date(year, at.getMonth(), Math.min(at.getDate(), new Date(year, at.getMonth() + 1, 0).getDate()));
    let next = on(today.getFullYear());
    if (next < today) next = on(today.getFullYear() + 1);
    return Math.round((next.getTime() - today.getTime()) / DAY);
  }
  return Math.round((at.getTime() - today.getTime()) / DAY);
}

/** The ones still ahead, nearest first. */
export function upcoming(events: readonly CountdownEvent[], now: number): { name: string; days: number }[] {
  return events
    .map((e) => ({ name: e.name, days: daysUntil(e.date, now, e.yearly) }))
    .filter((e): e is { name: string; days: number } => e.days !== null && e.days >= 0)
    .sort((a, b) => a.days - b.days);
}

/** A row of the list: days to a date ahead, or since one gone by. */
export interface CountdownRow {
  name: string;
  days: number;
  /** A date gone by: `days` is how many days ago. */
  since: boolean;
  /** On the anniversary of a date gone by: how many years. */
  years: number;
  /** A day worth marking for a date gone by: an anniversary, or a round hundred days. */
  milestone: boolean;
}

/**
 * What the list shows: the dates ahead and the ones gone by that count the
 * days since, nearest to today first (a date ahead before one gone by the
 * same number of days away).
 */
export function countdownRows(events: readonly CountdownEvent[], now: number): CountdownRow[] {
  const rows: CountdownRow[] = [];
  for (const e of events) {
    const days = daysUntil(e.date, now, e.yearly);
    if (days === null) continue;
    if (days >= 0) rows.push({ name: e.name, days, since: false, years: 0, milestone: false });
    else if (e.showDaysSince && !e.yearly) {
      const years = anniversary(parseDay(e.date)!, now);
      rows.push({ name: e.name, days: -days, since: true, years, milestone: years > 0 || -days % 100 === 0 });
    }
  }
  return rows.sort((a, b) => a.days - b.days || Number(a.since) - Number(b.since));
}

/** The colour of a date: red from `alertDays` before, amber from `warnDays`. */
export function countdownLevel(days: number, o: { warnDays: number; alertDays: number }): 'alert' | 'warn' | 'normal' {
  return days <= o.alertDays ? 'alert' : days <= o.warnDays ? 'warn' : 'normal';
}

/** Sample dates relative to `now`, for the gallery, in the user's language: one of them yearly, with a year long gone. */
export function demoEvents(now: number, locale = 'en'): CountdownEvent[] {
  const tr = (text: Localized) => localize(text, locale);
  return [
    { name: tr({ en: 'Project deadline', es: 'Entrega del proyecto', de: 'Projektabgabe', 'zh-Hant': '專案截止', 'zh-Hans': '项目截止' }), date: dayOffset(now, 1) },
    { name: tr({ en: 'Holidays', es: 'Vacaciones', de: 'Urlaub', 'zh-Hant': '休假', 'zh-Hans': '假期' }), date: dayOffset(now, 5) },
    { name: tr({ en: 'Moved into the new flat', es: 'Mudanza al piso nuevo', de: 'Umzug in die neue Wohnung', 'zh-Hant': '搬進新家', 'zh-Hans': '搬进新家' }), date: dayOffset(now, -9), showDaysSince: true },
    { name: tr({ en: "Sam's birthday", es: 'Cumpleaños de Sam', de: 'Sams Geburtstag', 'zh-Hant': '小美的生日', 'zh-Hans': '小美的生日' }), date: `1990${dayOffset(now, 12).slice(4)}`, yearly: true },
    { name: tr({ en: 'Linear algebra exam', es: 'Examen de álgebra lineal', de: 'Klausur Lineare Algebra', 'zh-Hant': '線性代數考試', 'zh-Hans': '线性代数考试' }), date: dayOffset(now, 26) },
    { name: tr({ en: 'Conference talk', es: 'Charla en el congreso', de: 'Konferenzvortrag', 'zh-Hant': '研討會演講', 'zh-Hans': '大会演讲' }), date: dayOffset(now, 74) },
  ];
}

const OPTIONS = t.object({
  events: t.list(
    t.object({
      name: t.string({ label: { en: 'What', es: 'Qué', 'zh-Hant': '事項', 'zh-Hans': '事项', de: 'Was' }, placeholder: 'Holidays' }),
      date: t.string({ format: 'date', label: { en: 'Date', es: 'Fecha', 'zh-Hant': '日期', 'zh-Hans': '日期', de: 'Datum' }, placeholder: '2027-01-25' }),
      yearly: t.boolean({ label: { en: 'Every year', es: 'Cada año', 'zh-Hant': '每年', 'zh-Hans': '每年', de: 'Jedes Jahr' }, help: { en: 'Birthdays and anniversaries: the year of the date doesn’t matter.', es: 'Cumpleaños y aniversarios: el año de la fecha da igual.', 'zh-Hant': '生日和紀念日：日期的年份不影響。', 'zh-Hans': '生日和纪念日：日期中的年份无所谓。', de: 'Geburtstage und Jahrestage: Das Jahr des Datums spielt keine Rolle.' } }),
      showDaysSince: t.boolean({
        label: { en: 'Then count the days since', es: 'Después, contar los días desde', 'zh-Hant': '之後顯示已過天數', 'zh-Hans': '之后显示已过天数', de: 'Danach die Tage seitdem zählen' },
        help: {
          en: 'Once the date has passed, show how long ago it was (a move, a first day, the day you quit smoking) instead of hiding it: in years on its anniversaries.',
          es: 'Cuando la fecha pase, muestra cuánto hace (una mudanza, un primer día, el día que dejaste de fumar) en vez de ocultarla: en años en sus aniversarios.',
          'zh-Hant': '日期過去後，顯示已過去多久（搬家、第一天上班、戒菸那天），而不是隱藏；週年當天以年計。',
          'zh-Hans': '日期过去后，显示已过去多久（搬家、第一天上班、戒烟那天），而不是隐藏；周年当天以年计。',
          de: 'Wenn das Datum vorbei ist, zeigen, wie lange es her ist (ein Umzug, ein erster Tag, der Tag, an dem du mit dem Rauchen aufgehört hast), statt es auszublenden: an Jahrestagen in Jahren.',
        },
      }),
    }),
    {
      label: { en: 'Dates', es: 'Fechas', 'zh-Hant': '日期', 'zh-Hans': '日期', de: 'Termine' },
      help: {
        en: 'Past dates hide themselves, unless they count the days since; yearly ones come back.',
        es: 'Las fechas pasadas desaparecen solas, salvo las que cuentan los días desde; las de cada año vuelven.',
        'zh-Hant': '過去的日期會自動隱藏（設為顯示已過天數的除外）；每年的日期會再次出現。',
        'zh-Hans': '过去的日期会自动隐藏（设为显示已过天数的除外）；每年的日期会再次出现。',
        de: 'Vergangene Termine verschwinden von selbst, außer sie zählen die Tage seitdem; jährliche kommen wieder.',
      },
    },
  ),
  ...listOptions({ rows: 4 }),
  warnDays: t.integer({ default: 7, min: 0, max: 365, unit: 'd', label: { en: 'Amber from (days before)', es: 'Ámbar desde (días antes)', 'zh-Hant': '琥珀色起始（提前天數）', 'zh-Hans': '琥珀色起始（提前天数）', de: 'Gelb ab (Tage vorher)' } }),
  alertDays: t.integer({ default: 1, min: 0, max: 365, unit: 'd', label: { en: 'Red from (days before)', es: 'Rojo desde (días antes)', 'zh-Hant': '紅色起始（提前天數）', 'zh-Hans': '红色起始（提前天数）', de: 'Rot ab (Tage vorher)' }, help: { en: '0: only on the day.', es: '0: sólo el mismo día.', 'zh-Hant': '0：只在當天。', 'zh-Hans': '0：仅当天。', de: '0: nur am Tag selbst.' } }),
});

const W = {
  days: { en: 'days', es: 'días', 'zh-Hant': '天', 'zh-Hans': '天', de: 'Tage' },
  daysSince: { en: 'days since', es: 'días desde', 'zh-Hant': '天前', 'zh-Hans': '天前', de: 'Tage seit' },
  yearsSince: { en: { one: 'year since', other: 'years since' }, es: { one: 'año desde', other: 'años desde' }, de: { one: 'Jahr seit', other: 'Jahre seit' }, 'zh-Hant': { other: '年前' }, 'zh-Hans': { other: '年前' } },
  today: { en: 'today', es: 'hoy', 'zh-Hant': '今天', 'zh-Hans': '今天', de: 'heute' },
  tomorrow: { en: 'tomorrow', es: 'mañana', 'zh-Hant': '明天', 'zh-Hans': '明天', de: 'morgen' },
  yesterday: { en: 'yesterday', es: 'ayer', 'zh-Hant': '昨天', 'zh-Hans': '昨天', de: 'gestern' },
} satisfies Record<string, Localized | Record<string, PluralForms>>;

/** What goes in a row's first column: a number and its unit, or a word in the number's place. */
function cell(e: CountdownRow, ctx: { t: (x: Localized) => string; plural: (n: number, f: Record<string, PluralForms>) => string; locale: string }): { number?: string; unit?: string; word?: string } {
  if (!e.since) {
    if (e.days === 0) return { word: ctx.t(W.today) };
    if (e.days === 1) return { word: ctx.t(W.tomorrow) };
    return { number: count(e.days, ctx.locale), unit: ctx.t(W.days) };
  }
  if (e.years > 0) return { number: count(e.years, ctx.locale), unit: ctx.plural(e.years, W.yearsSince) };
  if (e.days === 1) return { word: ctx.t(W.yesterday) };
  return { number: count(e.days, ctx.locale), unit: ctx.t(W.daysSince) };
}

/** The dates to count: the user's, or the sample ones in the editor while there are none. */
const eventsOf = (options: { events: CountdownEvent[] }, data: CountdownEvent[] | undefined) => (options.events.length ? options.events : (data ?? []));

export const countdown = defineWidget<typeof OPTIONS, CountdownEvent[]>({
  id: 'countdown',
  name: { en: 'Countdown', es: 'Cuenta atrás', 'zh-Hant': '倒數', 'zh-Hans': '倒计时', de: 'Countdown' },
  description: {
    en: 'Days left until your important dates, nearest first, and the days since the ones that still count once they pass. Birthdays and anniversaries come back every year.',
    es: 'Los días que faltan para tus fechas importantes, la más cercana primero, y los días desde las que siguen contando cuando pasan. Cumpleaños y aniversarios vuelven cada año.',
    'zh-Hant': '距離重要日期還有幾天，最近的排在前面；過去後仍重要的日期，則顯示已過幾天。生日和紀念日每年都會再出現。',
    'zh-Hans': '距离重要日期还有几天，最近的排在前面；过去后仍重要的日期，则显示已过几天。生日和纪念日每年都会再出现。',
    de: 'Die Tage bis zu deinen wichtigen Terminen, der nächste zuerst, und die Tage seit denen, die auch danach zählen. Geburtstage und Jahrestage kommen jedes Jahr wieder.',
  },
  icon: 'hourglass',
  category: 'time',
  tags: ['magicmirror', 'dates'],
  size: { min: { w: 240, h: 100 }, preferred: { w: 400, h: 300 } },
  options: OPTIONS,
  redraw: 'minute',
  empty: ({ options, data, now }) => !countdownRows(eventsOf(options, data), now).length,
  render(g, ctx) {
    const { box, options, data, now, theme, kit, t: tr } = ctx;
    const { colors, fonts } = theme;
    // Unconfigured in the editor: the sample dates (`data` only exists there).
    const list = countdownRows(eventsOf(options, data ?? (ctx.preview ? demoEvents(now, ctx.locale) : undefined)), now);
    if (!list.length) return drawEmpty(g, ctx, tr({ en: 'Nothing coming up', es: 'Nada a la vista', 'zh-Hant': '近期沒有事項', 'zh-Hans': '近期没有事项', de: 'Nichts in Sicht' }));
    const { plan, colW, slots, hidden, more } = flow(box, list.length, options, { sizes: { 'one-line': { min: 24, max: isColumn(box) ? 130 : isBar(box) ? 100 : 76 } } });
    const rowH = plan.rowH;
    const colorOf = (e: CountdownRow) => {
      const level = e.since ? (e.milestone ? 'milestone' : 'normal') : countdownLevel(e.days, options);
      return level === 'alert' ? colors.alert : level === 'warn' ? colors.warn : level === 'milestone' ? colors.ok : colors.ink;
    };
    const shown = list.slice(0, slots.length).map((e) => ({ ...e, ...cell(e, ctx) }));
    if (isColumn(box) && rowH >= 90) {
      // A column: the days big, and what they lead to under them, across the whole width.
      const big = Math.round(Math.min(rowH * 0.46, colW * 0.3));
      const small = Math.min(...shown.map((e) => fit(g, ctx, e.name, colW, Math.round(rowH * 0.25), Math.round(rowH * 0.14))));
      shown.forEach((e, i) => {
        const { x, y } = slots[i]!;
        const base = y + big * 0.9;
        const color = colorOf(e);
        if (e.number !== undefined) {
          const w = line(g, ctx, e.number, x, base, colW, { size: big, color });
          line(g, ctx, e.unit!, x + w + big * 0.2, base, colW - w - big * 0.2, { size: Math.round(big * 0.5), color: colors.inkDim });
        } else line(g, ctx, e.word!, x, base, colW, { size: fit(g, ctx, e.word!, colW, Math.round(big * 0.85), 12), color });
        line(g, ctx, e.name, x, base + small * 1.35, colW, { size: small, color: colors.ink });
      });
      if (more) drawMore(g, ctx, { hidden, more });
      return;
    }
    // The number, right-aligned in its column, as wide as the longest one; its unit after it, as wide as the longest.
    const numbers = shown.filter((e) => e.number !== undefined);
    const metricsOf = (size: number) => {
      const unitSize = Math.round(size * 0.5);
      const numW = Math.max(...numbers.map((e) => kit.measureTracked(g, e.number!, { size, family: fonts.sans })), kit.measureTracked(g, '00', { size, family: fonts.sans }));
      const unitW = Math.max(0, ...numbers.map((e) => kit.measureTracked(g, e.unit!, { size: unitSize, family: fonts.sans })));
      const indent = numW + size * 0.18 + unitW + size * 0.35;
      const nameW = colW - indent;
      // One size for every name: the largest at which they all fit (within limits).
      const nameSize = Math.min(...shown.map((e) => kit.fitSize(g, e.name, nameW, { size: Math.round(size * 0.8), family: fonts.sans }, Math.max(11, Math.round(size * 0.5)))));
      const cut = shown.some((e) => kit.measureTracked(g, e.name, { size: nameSize, family: fonts.sans }) > nameW);
      return { size, unitSize, numW, indent, nameW, nameSize, cut };
    };
    let m = metricsOf(Math.round(clamp(Math.min(rowH * 0.62, colW / 8), 12, 160)));
    // Big numbers never at the cost of a name cut short.
    while (m.cut && m.size > 48) m = metricsOf(Math.max(48, Math.round(m.size * 0.9)));
    const { size, unitSize, numW, indent, nameW, nameSize } = m;
    shown.forEach((e, i) => {
      const { x, y } = slots[i]!;
      const base = y + rowH / 2 + size * 0.36;
      const color = colorOf(e);
      if (e.number !== undefined) {
        kit.drawTracked(g, e.number, x + numW, base, { size, family: fonts.sans, color, align: 'right' });
        kit.drawTracked(g, e.unit!, x + numW + size * 0.18, base, { size: unitSize, family: fonts.sans, color: colors.inkDim });
      } else {
        // "today" / "tomorrow" / "yesterday" take the number's place, in its colour.
        // By its ink: a "y" may reach back past its start (a serif one does).
        const wordW = indent - size * 0.3;
        const ws = fit(g, ctx, e.word!, wordW, Math.round(size * 0.8), unitSize);
        line(g, ctx, e.word!, x, base, wordW, { size: ws, color });
      }
      const name = kit.truncate(g, e.name, nameW, { size: nameSize, family: fonts.sans });
      kit.drawTracked(g, name, x + indent, base, { size: nameSize, family: fonts.sans, color: colors.ink });
    });
    if (more) drawMore(g, ctx, { hidden, more }, { indent });
  },
  // Configured with options only: the sample dates are drawn by `render` in the editor.
  demo: ({ now, locale }) => ({ data: demoEvents(now, locale) }),
});
