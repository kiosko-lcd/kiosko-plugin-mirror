/**
 * Upkeep: the chores that come back every so often (the water filter, the
 * boiler, the smoke alarm's battery). Each has how often and when it was
 * last done; the list shows the ones late, never done or due within a few
 * days, the latest first, and nothing otherwise. A tap on one asks "done?",
 * a second marks it done today (and a third, a moment after, undoes it).
 * What was done when is kept in the plugin's data folder, shared by every
 * screen; a day in the options does for a screen without touch.
 */
import { defineWidget, drawEmpty, drawMore, listLayout, listOptions, localize, t, type Box, type ListPlan, type Localized, type PluralForms, type RenderContext } from '@kiosko/sdk';
import { addPeriod, calendarDays, count, parseDay, shortDate, UNITS, type Unit } from './days.ts';
import { fit, isInk, line, measure, mix } from './draw.ts';
import { EMPTY, keyOf, MARKS, marksOf, writeMark, type Chore, type Marks } from './marks.ts';
import { clamp, dayOffset } from './util.ts';

export interface ChoreTask {
  name: string;
  every: number;
  unit: Unit;
  /** `YYYY-MM-DD`: when it was last done, if known (optional). */
  last?: string;
}

export interface DueChore {
  key: string;
  name: string;
  every: number;
  unit: Unit;
  /** When it was last done (epoch ms); undefined: never. */
  last?: number;
  /** The day it is due (local midnight); undefined: never done, due now. */
  next?: number;
  /** Calendar days from today to `next` (negative: late). */
  days?: number;
}

/** Every chore with when it is due, the most pressing first: late (the latest first), never done, then by the days left. */
export function choresDue(tasks: readonly ChoreTask[], marks: Marks, now: number): DueChore[] {
  const out: DueChore[] = [];
  for (const task of tasks) {
    const name = task.name.trim();
    const every = Math.round(task.every);
    if (!name || !(every >= 1)) continue;
    const key = keyOf(name);
    const done = [marks.chores[key]?.done, parseDay(task.last) ?? undefined].filter((x): x is number => x !== undefined && x <= now);
    const last = done.length ? Math.max(...done) : undefined;
    const next = last === undefined ? undefined : addPeriod(last, every, task.unit);
    out.push({ key, name, every, unit: task.unit, ...(last !== undefined ? { last, next, days: calendarDays(now, next!) } : {}) });
  }
  const rank = (c: DueChore) => c.days ?? -0.5;
  return out.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

/** The ones to show: late, never done, or due within `ahead` days (the `aheadDays` option). */
export const choresShown = (tasks: readonly ChoreTask[], marks: Marks, now: number, ahead: number) => choresDue(tasks, marks, now).filter((c) => c.days === undefined || c.days <= ahead);

/** Marks a chore done at `now`; returns its entry before, for the undo. */
export function markDone(dir: string, key: string, now: number): Chore | undefined {
  let before: Chore | undefined;
  writeMark(dir, 'chores', key, now, (cur) => {
    before = cur;
    return { done: now };
  });
  return before;
}

/** Puts back what a "done" replaced, unless it changed again since. */
export function undoDone(dir: string, v: UpkeepUndo, now: number): void {
  writeMark(dir, 'chores', v.key, now, (cur) => (cur && cur.at === v.at ? (v.before ?? undefined) : cur));
}

export interface UpkeepUndo {
  key: string;
  name: string;
  before: Chore | null;
  at: number;
}
/** The view after a tap: a chore asking "done?", or one just marked done that can be undone. */
export type UpkeepView = { confirm: string } | { undo: UpkeepUndo };
const isUndo = (v: unknown): v is { undo: UpkeepUndo } => !!v && typeof v === 'object' && 'undo' in v;
const confirming = (v: unknown) => (v && typeof v === 'object' && 'confirm' in v ? String((v as { confirm: unknown }).confirm) : undefined);

const L5 = (en: string, es: string, de: string, hans: string, hant: string): Localized => ({ en, es, de, 'zh-Hans': hans, 'zh-Hant': hant });

const UNIT_LABELS: Record<Unit, Localized> = {
  days: L5('days', 'días', 'Tage', '天', '天'),
  weeks: L5('weeks', 'semanas', 'Wochen', '周', '週'),
  months: L5('months', 'meses', 'Monate', '个月', '個月'),
  years: L5('years', 'años', 'Jahre', '年', '年'),
};

const OPTIONS = t.object({
  tasks: t.list(
    t.object({
      name: t.string({ label: L5('What', 'Qué', 'Was', '事项', '事項'), placeholder: 'Change the water filter', maxLength: 60 }),
      every: t.integer({ default: 3, min: 1, max: 999, label: L5('Every', 'Cada', 'Alle', '每', '每') }),
      unit: t.enum(UNITS, { default: 'months', label: L5('Unit', 'Unidad', 'Einheit', '单位', '單位'), labels: UNIT_LABELS }),
      last: t.string({
        format: 'date',
        label: L5('Last done', 'Hecha por última vez', 'Zuletzt erledigt', '上次完成', '上次完成'),
        placeholder: '2026-09-12',
        help: L5(
          'Optional, to start with, or on a screen without touch: after that a tap marks it done. The later of the two counts.',
          'Opcional, para empezar, o en una pantalla sin táctil: después, un toque la marca como hecha. Cuenta la más reciente de las dos.',
          'Optional, für den Anfang oder auf einem Bildschirm ohne Touch: danach markiert ein Tippen sie als erledigt. Das spätere der beiden zählt.',
          '可选，用于起始或无触控的屏幕：之后轻触即可标记完成。以两者中较晚的为准。',
          '可選，用於起始或無觸控的螢幕：之後輕觸即可標記完成。以兩者中較晚的為準。',
        ),
      }),
    }),
    {
      label: L5('Chores', 'Tareas', 'Aufgaben', '保养项目', '保養項目'),
      help: L5(
        'Each with how often. Same words, same chore on every screen.',
        'Cada una con cada cuánto. Mismas palabras, misma tarea en todas las pantallas.',
        'Jede mit ihrem Abstand. Gleiche Worte, gleiche Aufgabe auf allen Bildschirmen.',
        '每项设定间隔。文字相同即为同一项，所有屏幕共用。',
        '每項設定間隔。文字相同即為同一項，所有螢幕共用。',
      ),
    },
  ),
  aheadDays: t.integer({
    default: 7,
    min: 0,
    max: 365,
    unit: 'd',
    label: L5('Show from (days before it’s due)', 'Mostrar desde (días antes de tocar)', 'Zeigen ab (Tage vor Fälligkeit)', '提前显示（天）', '提前顯示（天）'),
    help: L5(
      '0: only once it’s due. Late ones and the ones never done always show.',
      '0: solo cuando ya toca. Las atrasadas y las nunca hechas se ven siempre.',
      '0: erst wenn sie fällig ist. Überfällige und nie erledigte erscheinen immer.',
      '0：到期时才显示。逾期和从未做过的始终显示。',
      '0：到期時才顯示。逾期和從未做過的始終顯示。',
    ),
  }),
  ...listOptions({ rows: 4, layouts: ['one-line', 'detailed'] }),
});
type Opts = typeof OPTIONS.default;
type Data = { tasks: ChoreTask[]; marks: Marks } | undefined;

const W = {
  late: { en: { one: 'day late', other: 'days late' }, es: { one: 'día de retraso', other: 'días de retraso' }, de: { one: 'Tag überfällig', other: 'Tage überfällig' }, 'zh-Hans': { other: '天前到期' }, 'zh-Hant': { other: '天前到期' } },
  every: {
    days: { en: { other: 'Every {n} days' }, es: { other: 'Cada {n} días' }, de: { other: 'Alle {n} Tage' }, 'zh-Hans': { other: '每 {n} 天' }, 'zh-Hant': { other: '每 {n} 天' } },
    weeks: { en: { other: 'Every {n} weeks' }, es: { other: 'Cada {n} semanas' }, de: { other: 'Alle {n} Wochen' }, 'zh-Hans': { other: '每 {n} 周' }, 'zh-Hant': { other: '每 {n} 週' } },
    months: { en: { other: 'Every {n} months' }, es: { other: 'Cada {n} meses' }, de: { other: 'Alle {n} Monate' }, 'zh-Hans': { other: '每 {n} 个月' }, 'zh-Hant': { other: '每 {n} 個月' } },
    years: { en: { other: 'Every {n} years' }, es: { other: 'Cada {n} años' }, de: { other: 'Alle {n} Jahre' }, 'zh-Hans': { other: '每 {n} 年' }, 'zh-Hant': { other: '每 {n} 年' } },
  } satisfies Record<Unit, Record<string, PluralForms>>,
};

const T = {
  days: L5('days', 'días', 'Tage', '天', '天'),
  today: L5('today', 'hoy', 'heute', '今天', '今天'),
  tomorrow: L5('tomorrow', 'mañana', 'morgen', '明天', '明天'),
  due: L5('due', 'pendiente', 'fällig', '待办', '待辦'),
  everyOne: { days: L5('Every day', 'Cada día', 'Jeden Tag', '每天', '每天'), weeks: L5('Every week', 'Cada semana', 'Jede Woche', '每周', '每週'), months: L5('Every month', 'Cada mes', 'Jeden Monat', '每月', '每月'), years: L5('Every year', 'Cada año', 'Jedes Jahr', '每年', '每年') } satisfies Record<Unit, Localized>,
  done: L5('done {d}', 'hecha el {d}', 'erledigt am {d}', '上次 {d}', '上次 {d}'),
  never: L5('never done', 'sin hacer aún', 'noch nie erledigt', '从未做过', '從未做過'),
  confirm: L5('Done? Tap again', '¿Hecha? Toca otra vez', 'Erledigt? Noch einmal tippen', '完成了？再轻触一次', '完成了？再輕觸一次'),
  doneTitle: L5('Done: {name}', 'Hecha: {name}', 'Erledigt: {name}', '已完成：{name}', '已完成：{name}'),
  nextTime: L5('Next time: {d}', 'Próxima vez: {d}', 'Nächstes Mal: {d}', '下次：{d}', '下次：{d}'),
  undo: L5('Tap to undo', 'Toca para deshacer', 'Tippen zum Rückgängigmachen', '轻触撤销', '輕觸復原'),
  hint: L5('Tap a chore when it’s done', 'Toca una tarea cuando la hagas', 'Tippe auf eine Aufgabe, wenn sie erledigt ist', '完成后轻触该项', '完成後輕觸該項'),
  empty: L5('Nothing due', 'Nada pendiente', 'Nichts fällig', '暂无待办保养', '暫無待辦保養'),
};

/** The sample chores of the gallery: one late, one due tomorrow, one in four days, one never done, one far off. */
export function demoChores(now: number, locale = 'en'): { tasks: ChoreTask[]; marks: Marks } {
  const tr = (x: Localized) => localize(x, locale);
  return {
    tasks: [
      { name: tr(L5('Change the water filter', 'Cambiar el filtro del agua', 'Wasserfilter wechseln', '更换滤水芯', '更換濾水芯')), every: 8, unit: 'weeks', last: dayOffset(now, -65) },
      { name: tr(L5('Descale the coffee machine', 'Descalcificar la cafetera', 'Kaffeemaschine entkalken', '咖啡机除垢', '咖啡機除垢')), every: 6, unit: 'weeks', last: dayOffset(now, -41) },
      { name: tr(L5('Clean the cooker hood filter', 'Limpiar el filtro de la campana', 'Dunstabzugsfilter reinigen', '清洗抽油烟机滤网', '清洗抽油煙機濾網')), every: 30, unit: 'days', last: dayOffset(now, -26) },
      { name: tr(L5('Smoke alarm battery', 'Pila del detector de humo', 'Rauchmelder-Batterie', '烟雾报警器电池', '煙霧警報器電池')), every: 1, unit: 'years' },
      { name: tr(L5('Bleed the radiators', 'Purgar los radiadores', 'Heizkörper entlüften', '暖气片放气', '暖氣片放氣')), every: 1, unit: 'years', last: dayOffset(now, -200) },
    ],
    marks: EMPTY,
  };
}

type Ctx = Pick<RenderContext<Opts, Data>, 'options' | 'sources' | 'data' | 'now'> & { preview?: boolean; locale?: string };

/** The chores and marks to use: the user's, or the sample ones in the editor while there are none. */
function subject(ctx: Ctx): { tasks: ChoreTask[]; marks: Marks } {
  if (ctx.options.tasks.length) return { tasks: ctx.options.tasks as ChoreTask[], marks: marksOf(ctx.sources) };
  return ctx.data ?? (ctx.preview ? demoChores(ctx.now, ctx.locale ?? 'en') : { tasks: [], marks: marksOf(ctx.sources) });
}

/** Where each chore goes: in rows, and in columns side by side on a wide bar. */
export interface Slots {
  /** The rows of one column (all columns are alike). */
  plan: ListPlan<'one-line' | 'detailed'>;
  colW: number;
  /** One box per chore shown, column after column. */
  slots: Box[];
  hidden: number;
  /** Where "+N more" goes: under the last column. */
  more: Box | null;
}

const COL_GAP = 24;

/** The rows (and columns), laid out the same for `render` and `tap`. */
export function slotsOf(box: Box, n: number, options: Pick<Opts, 'rows' | 'layout'>): Slots {
  const limit = options.rows > 0 ? Math.min(n, options.rows) : n;
  // Columns of at least 560 px on a wide bar, as few as hold the chores.
  let cols = box.w >= 900 && box.w >= box.h * 2.8 ? Math.max(1, Math.min(limit, 4, Math.floor((box.w + COL_GAP) / (560 + COL_GAP)))) : 1;
  cols = Math.max(1, Math.ceil(limit / Math.ceil(limit / cols)));
  const colW = (box.w - COL_GAP * (cols - 1)) / cols;
  const plan = listLayout({ x: box.x, y: box.y, w: colW, h: box.h }, Math.ceil(n / cols), { rows: options.rows > 0 ? Math.ceil(options.rows / cols) : 0, layout: options.layout }, {
    sizes: { 'one-line': { min: 24, max: 64 }, detailed: { min: 44, max: 96 } },
    auto: (b, k) => (b.h / Math.max(k, 1) >= 56 ? 'detailed' : 'one-line'),
  });
  const slots: Box[] = [];
  for (let c = 0; c < cols; c++) for (const r of plan.rows) if (slots.length < limit) slots.push({ ...r, x: box.x + c * (colW + COL_GAP), w: colW });
  const hidden = n - slots.length;
  const lastX = box.x + (cols - 1) * (colW + COL_GAP);
  let more: Box | null = null;
  if (hidden > 0 && plan.more) more = { ...plan.more, x: lastX, w: colW };
  else if (hidden > 0 && slots.length) {
    // Cut by the rows asked for, with room under the rows: the line there.
    const bottom = Math.max(...slots.map((r) => r.y + r.h));
    const h = Math.min(24, box.y + box.h - bottom);
    if (h >= 12) more = { x: lastX, y: bottom, w: colW, h };
  }
  return { plan, colW, slots, hidden, more };
}

/** The first column of a row: how late or how soon, a number with its unit or a word, and its colour. */
function cell(c: DueChore, ctx: Pick<RenderContext<unknown, unknown>, 't' | 'plural' | 'locale' | 'theme'>): { number?: string; unit?: string; word?: string; color: string } {
  const k = ctx.theme.colors;
  if (c.days === undefined) return { word: ctx.t(T.due), color: k.warn };
  if (c.days < 0) return { number: count(-c.days, ctx.locale), unit: ctx.plural(-c.days, W.late), color: k.alert };
  if (c.days === 0) return { word: ctx.t(T.today), color: k.warn };
  if (c.days === 1) return { word: ctx.t(T.tomorrow), color: k.warn };
  return { number: count(c.days, ctx.locale), unit: ctx.t(T.days), color: k.ink };
}

/** "Every 3 months · done 12 Sep". */
function detail(c: DueChore, ctx: Pick<RenderContext<unknown, unknown>, 't' | 'plural' | 'locale' | 'now'>): string {
  const every = c.every === 1 ? ctx.t(T.everyOne[c.unit]) : ctx.plural(c.every, W.every[c.unit]);
  return `${every} · ${c.last === undefined ? ctx.t(T.never) : ctx.t(T.done).replace('{d}', shortDate(c.last, ctx.locale, ctx.now))}`;
}

export const upkeep = defineWidget<typeof OPTIONS, Data, UpkeepView>({
  id: 'upkeep',
  name: L5('Upkeep', 'Mantenimiento', 'Wartung', '定期保养', '定期保養'),
  description: L5(
    'Chores that come back every so often (the water filter, the boiler, the smoke alarm’s battery): the ones late or due soon, and nothing otherwise. A tap marks one done.',
    'Tareas que vuelven cada cierto tiempo (el filtro del agua, la caldera, la pila del detector de humo): las atrasadas o que tocan pronto, y nada si no hay. Un toque marca una como hecha.',
    'Aufgaben, die regelmäßig wiederkommen (der Wasserfilter, die Heizung, die Batterie des Rauchmelders): die überfälligen oder bald fälligen, sonst nichts. Ein Tippen markiert eine als erledigt.',
    '定期要做的事（换滤水芯、检修锅炉、换烟雾报警器电池）：只显示已逾期或即将到期的，没有则不显示。轻触即可标记完成。',
    '定期要做的事（換濾水芯、檢修鍋爐、換煙霧警報器電池）：只顯示已逾期或即將到期的，沒有則不顯示。輕觸即可標記完成。',
  ),
  icon: 'wrench',
  category: 'productivity',
  tags: ['magicmirror', 'dates', 'todo', 'home'],
  size: { min: { w: 240, h: 100 }, preferred: { w: 400, h: 300 } },
  options: OPTIONS,
  sources: [MARKS],
  redraw: 'minute',
  viewMs: 8_000,
  empty: (ctx) => {
    const { tasks, marks } = subject(ctx);
    return !choresShown(tasks, marks, ctx.now, ctx.options.aheadDays).length;
  },
  // A chore done is kept and shared on every screen: a tap that acts (touch mode "all").
  tapActs: true,
  tap: (ctx) => {
    const v = ctx.view;
    if (isUndo(v)) {
      undoDone(ctx.dataDir, v.undo, ctx.now);
      return { view: null };
    }
    const { tasks, marks } = subject(ctx);
    const list = choresShown(tasks, marks, ctx.now, ctx.options.aheadDays);
    const { slots } = slotsOf(ctx.box, list.length, ctx.options);
    const { x, y } = ctx.event;
    const i = slots.findIndex((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
    // Not on a chore: back to the list if it was asking, else the tile's.
    if (i < 0) return v ? { view: null } : { pass: true };
    const c = list[i]!;
    if (confirming(v) !== c.key) return { view: { confirm: c.key } };
    const before = markDone(ctx.dataDir, c.key, ctx.now);
    return { view: { undo: { key: c.key, name: c.name, before: before ?? null, at: ctx.now } } };
  },
  render(g, ctx) {
    const { box, theme, view } = ctx;
    const k = theme.colors;
    const { tasks, marks } = subject(ctx);

    if (isUndo(view)) {
      // Just marked done: which, when next, and the undo.
      const c = choresDue(tasks, marks, ctx.now).find((x) => x.key === view.undo.key);
      const size = Math.round(clamp(Math.min(box.h * 0.17, box.w / 11), 12, 40));
      const small = Math.round(size * 0.72);
      // The three lines, centred in the box.
      const height = size * 1.1 + small * (c?.next !== undefined ? 2.95 : 1.5);
      let y = box.y + Math.max(0, (box.h - height) / 2) + size * 1.1;
      const title = ctx.t(T.doneTitle).replace('{name}', view.undo.name);
      line(g, ctx, title, box.x, y, box.w, { size: fit(g, ctx, title, box.w, size, Math.max(10, Math.round(size * 0.6)), true), color: isInk(theme) ? k.ink : k.ok, bold: true });
      y += size * 0.5 + small * 1.3;
      if (c?.next !== undefined && y < box.y + box.h) {
        line(g, ctx, ctx.t(T.nextTime).replace('{d}', shortDate(c.next, ctx.locale, ctx.now)), box.x, y, box.w, { size: small, color: k.inkDim });
        y += small * 1.45;
      }
      if (y < box.y + box.h + small * 0.2) line(g, ctx, ctx.t(T.undo), box.x, Math.min(y, box.y + box.h - small * 0.3), box.w, { size: small, color: k.info, bold: true });
      return;
    }

    const list = choresShown(tasks, marks, ctx.now, ctx.options.aheadDays);
    if (!list.length) return drawEmpty(g, ctx, ctx.t(T.empty));
    const { plan, colW, slots, hidden, more } = slotsOf(box, list.length, ctx.options);
    const detailed = plan.layout === 'detailed';
    const rowH = plan.rowH;
    const minText = /^(zh|ja|ko)/i.test(ctx.locale) ? 14 : 10;
    const shown = list.slice(0, slots.length).map((c) => ({ c, ...cell(c, ctx) }));
    const numbers = shown.filter((r) => r.number !== undefined);
    /** Sizes and columns of a row: side by side, or (narrow) how late or soon above and the chore under it at full width. */
    const metricsOf = (narrow: boolean) => {
      const size = Math.round(clamp(Math.min(rowH * (narrow ? (rowH >= 84 ? 0.3 : 0.38) : detailed ? 0.46 : 0.62), colW / 8), 12, 44));
      const unitSize = Math.max(minText, Math.round(size * 0.5));
      const numW = narrow ? 0 : Math.max(measure(g, ctx, '00', { size }), ...numbers.map((r) => measure(g, ctx, r.number!, { size })));
      const unitW = Math.max(0, ...numbers.map((r) => measure(g, ctx, r.unit!, { size: unitSize })));
      const wordW = Math.max(0, ...shown.filter((r) => r.word).map((r) => measure(g, ctx, r.word!, { size: Math.round(size * 0.8) })));
      // The names start after the widest first column, never past 45 % of the column (a word then shrinks to fit).
      const indent = narrow ? 0 : Math.min(colW * 0.45, Math.max(numW + size * 0.18 + unitW, wordW) + size * 0.35);
      const nameW = colW - indent;
      const nameMin = Math.max(minText + 1, Math.round(size * 0.5));
      const nameSize = Math.min(...shown.map((r) => fit(g, ctx, r.c.name, nameW, Math.round(narrow ? rowH * (rowH >= 84 ? 0.24 : 0.3) : size * 0.8), nameMin)));
      const cut = shown.some((r) => measure(g, ctx, r.c.name, { size: nameSize }) > nameW);
      return { size, unitSize, numW, indent, nameW, nameSize, cut };
    };
    // Two lines a row and a name cut short side by side (or a narrow column): the narrow way.
    let m = metricsOf(false);
    const narrow = detailed && (colW < 300 || m.cut);
    if (narrow) m = metricsOf(true);
    const { size, unitSize, numW, indent, nameW, nameSize } = m;
    // Narrow rows tall enough take the details too, as a third line.
    const three = narrow && rowH >= 84;
    const detailSize = Math.max(minText, Math.round(Math.min(rowH * (three ? 0.18 : 0.26), nameSize * 0.8)));
    const asking = confirming(view);
    shown.forEach((r, i) => {
      const row = slots[i]!;
      const ask = asking === r.c.key;
      if (ask) {
        g.fillStyle = isInk(theme) ? mix(k.bg, k.ink, 0.12) : mix(k.surface, k.warn, 0.16);
        g.fillRect(row.x, row.y + 1, row.w, row.h - 2);
      }
      const base = narrow ? row.y + row.h * (three ? 0.32 : 0.44) : detailed ? row.y + row.h * 0.47 + size * 0.18 : row.y + row.h / 2 + size * 0.36;
      const nx = row.x + indent;
      if (r.number !== undefined) {
        // The number right-aligned in its column, its unit after it (cut when the column is narrowed).
        const nw = narrow ? measure(g, ctx, r.number, { size }) : numW;
        ctx.kit.drawTracked(g, r.number, row.x + nw, base, { size, family: theme.fonts.sans, color: r.color, align: 'right' });
        line(g, ctx, r.unit!, row.x + nw + size * 0.18, base, narrow ? row.w - nw - size * 0.18 : indent - nw - size * 0.38, { size: unitSize, color: k.inkDim });
      } else {
        const ws = narrow ? fit(g, ctx, r.word!, row.w, Math.round(size * 0.8), unitSize) : fit(g, ctx, r.word!, indent - size * 0.3, Math.round(size * 0.8), unitSize);
        line(g, ctx, r.word!, row.x, base, narrow ? row.w : indent, { size: ws, color: r.color });
      }
      const nameBase = narrow ? Math.min(row.y + row.h - nameSize * 0.3, base + nameSize * (three ? 1.3 : 1.45)) : base;
      if (ask) {
        const cs = fit(g, ctx, ctx.t(T.confirm), nameW, nameSize, Math.max(10, Math.round(nameSize * 0.6)), true);
        line(g, ctx, ctx.t(T.confirm), nx, nameBase, nameW, { size: cs, color: isInk(theme) ? k.ink : k.warn, bold: true });
      } else line(g, ctx, r.c.name, nx, nameBase, nameW, { size: nameSize, color: k.ink });
      if (detailed && (!narrow || three)) line(g, ctx, detail(r.c, ctx), nx, Math.min(row.y + row.h - detailSize * 0.35, nameBase + detailSize * (three ? 1.35 : 1.45)), nameW, { size: detailSize, color: k.inkDim });
    });
    if (more) drawMore(g, ctx, { hidden, more }, { indent });
    // Room under the rows, where taps reach: how to mark one done.
    const bottom = more ? more.y + more.h : Math.max(...slots.map((r) => r.y + r.h));
    const hs = Math.max(minText, Math.round(clamp(rowH * 0.3, 10, 20)));
    if (ctx.touch && !asking && box.y + box.h - bottom >= hs * 1.8) line(g, ctx, ctx.t(T.hint), box.x, box.y + box.h - hs * 0.45, box.w, { size: hs, color: k.inkFaint });
  },
  demo: ({ now, locale }) => ({ data: demoChores(now, locale) }),
});
