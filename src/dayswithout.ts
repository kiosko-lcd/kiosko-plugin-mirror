/**
 * Days without…: how many days since the last time (an incident at work, a
 * cigarette, sugar), the record to beat, and a reset with a tap when it
 * happens again. Two taps, so a stray finger doesn't wipe a long run, and a
 * moment to undo it. Counted in calendar days from the reset (or from a day
 * set in the options, for a run that began before the panel), kept in the
 * plugin's data folder: every screen with the same words shows the same
 * count. Nothing ticks between taps.
 */
import { defineWidget, localize, t, type Localized, type PluralForms, type RenderContext } from '@kiosko/sdk';
import { calendarDays, count, DAY, parseDay, shortDate } from './days.ts';
import { bar, fit, isInk, line, measure, mix } from './draw.ts';
import { EMPTY, keyOf, MARKS, marksOf, writeMark, type Marks, type Streak } from './marks.ts';
import { clamp } from './util.ts';

const OPTIONS = t.object({
  name: t.string({
    label: { en: 'What it counts', es: 'Qué cuentas', de: 'Was gezählt wird', 'zh-Hans': '计数内容', 'zh-Hant': '計數內容' },
    placeholder: 'Days without an incident',
    maxLength: 60,
    help: {
      en: 'As it should read on the card (“Days without sugar”). Counters with the same words share their count on every screen.',
      es: 'Tal como quieres leerlo en la tarjeta («Días sin azúcar»). Los contadores con las mismas palabras comparten la cuenta en todas las pantallas.',
      de: 'So, wie es auf der Karte stehen soll („Tage ohne Zucker“). Zähler mit denselben Worten teilen sich den Stand auf allen Bildschirmen.',
      'zh-Hans': '按卡片上想显示的写（“无糖天数”）。文字相同的计数器在所有屏幕上共用同一计数。',
      'zh-Hant': '按卡片上想顯示的寫（「無糖天數」）。文字相同的計數器在所有螢幕上共用同一計數。',
    },
  }),
  since: t.string({
    format: 'date',
    label: { en: 'Counting since', es: 'Contando desde', de: 'Gezählt seit', 'zh-Hans': '开始日期', 'zh-Hant': '開始日期' },
    placeholder: '2026-11-02',
    help: {
      en: 'Optional: the day the run began, if before you set this up, or on a screen without touch. A reset with a tap counts from then; the later of the two wins.',
      es: 'Opcional: el día en que empezó la racha, si fue antes de ponerlo, o en una pantalla sin táctil. Un reinicio con un toque cuenta desde entonces; gana la más reciente de las dos.',
      de: 'Optional: der Tag, an dem die Serie begann, falls vor dem Einrichten, oder auf einem Bildschirm ohne Touch. Ein Zurücksetzen per Tippen zählt ab dann; das spätere der beiden gilt.',
      'zh-Hans': '可选：连续记录开始的日期（若早于设置时），或用于无触控的屏幕。轻触重置后从重置时算起；以两者中较晚的为准。',
      'zh-Hant': '可選：連續紀錄開始的日期（若早於設定時），或用於無觸控的螢幕。輕觸重置後從重置時算起；以兩者中較晚的為準。',
    },
  }),
  showRecord: t.boolean({
    default: true,
    label: { en: 'Show the record', es: 'Mostrar el récord', de: 'Rekord zeigen', 'zh-Hans': '显示纪录', 'zh-Hant': '顯示紀錄' },
    help: {
      en: 'The longest run before this one, and a bar to beat it.',
      es: 'La racha más larga antes de esta, y una barra para batirla.',
      de: 'Die längste Serie vor dieser und ein Balken, um sie zu schlagen.',
      'zh-Hans': '此前最长的连续天数，以及一条用来超越它的进度条。',
      'zh-Hant': '此前最長的連續天數，以及一條用來超越它的進度條。',
    },
  }),
});
type Opts = typeof OPTIONS.default;

/** Where a counter stands at `now`. */
export interface StreakNow {
  /** Counting since (epoch ms); undefined: it hasn't started (no tap, no day in the options). */
  start?: number;
  /** Calendar days since `start`. */
  days?: number;
  /** The longest run before this one, in days (0: none yet). */
  best: number;
  resets: number;
  /** This run is longer than every one before it (and there was one). */
  record: boolean;
}

/** A counter at `now`, from its entry in the marks and the day in its options. */
export function streakNow(o: Pick<Opts, 'name' | 'since'>, marks: Marks, now: number): StreakNow {
  const s = marks.streaks[keyOf(o.name)];
  const set = parseDay(o.since);
  // A day in the options that hasn't come yet doesn't count.
  const starts = [s?.start, set !== null && set <= now ? set : undefined].filter((x): x is number => x !== undefined);
  const start = starts.length ? Math.max(...starts) : undefined;
  const days = start === undefined ? undefined : Math.max(0, calendarDays(start, now));
  const best = s?.best ?? 0;
  return { ...(start !== undefined ? { start, days } : {}), best, resets: s?.resets ?? 0, record: days !== undefined && best > 0 && days > best };
}

/** The view after a tap: asking for the second tap, or a reset that can still be undone. */
export type StreakView = 'confirm' | { undo: Streak | null; at: number; started?: boolean };

/**
 * Resets a counter (or starts it, the first time): the run that ends
 * becomes the record if it is the longest. Returns the entry it had, for
 * the undo.
 */
export function resetStreak(dir: string, o: Pick<Opts, 'name' | 'since'>, now: number): Streak | undefined {
  let before: Streak | undefined;
  const key = keyOf(o.name);
  writeMark(dir, 'streaks', key, now, (cur) => {
    before = cur;
    const st = streakNow(o, cur ? { ...EMPTY, streaks: { [key]: cur } } : EMPTY, now);
    if (st.start === undefined) return { start: now, best: 0, resets: 0 };
    const ran = st.days!;
    const longer = ran > st.best;
    const bestEnd = longer ? now : cur?.bestEnd;
    return { start: now, best: longer ? ran : st.best, ...(bestEnd !== undefined ? { bestEnd } : {}), resets: st.resets + 1 };
  });
  return before;
}

/** Puts back what a reset replaced, unless the counter changed again since. */
export function undoReset(dir: string, name: string, v: { undo: Streak | null; at: number }, now: number): void {
  writeMark(dir, 'streaks', keyOf(name), now, (cur) => (cur && cur.at === v.at ? (v.undo ?? undefined) : cur));
}

const isUndo = (v: unknown): v is { undo: Streak | null; at: number; started?: boolean } => !!v && typeof v === 'object' && 'undo' in v && 'at' in v;

const W = {
  days: { en: { one: 'day', other: 'days' }, es: { one: 'día', other: 'días' }, de: { one: 'Tag', other: 'Tage' }, 'zh-Hans': { other: '天' }, 'zh-Hant': { other: '天' } },
  record: { en: { one: 'Record: {n} day', other: 'Record: {n} days' }, es: { one: 'Récord: {n} día', other: 'Récord: {n} días' }, de: { one: 'Rekord: {n} Tag', other: 'Rekord: {n} Tage' }, 'zh-Hans': { other: '纪录：{n} 天' }, 'zh-Hant': { other: '紀錄：{n} 天' } },
  resets: { en: { one: '1 reset', other: '{n} resets' }, es: { one: '1 reinicio', other: '{n} reinicios' }, de: { one: '1 Neustart', other: '{n} Neustarts' }, 'zh-Hans': { other: '重置 {n} 次' }, 'zh-Hant': { other: '重置 {n} 次' } },
} satisfies Record<string, Record<string, PluralForms>>;

const T = {
  since: { en: 'since {d}', es: 'desde el {d}', de: 'seit {d}', 'zh-Hans': '自 {d} 起', 'zh-Hant': '自 {d} 起' },
  sinceToday: { en: 'since today', es: 'desde hoy', de: 'seit heute', 'zh-Hans': '自今天起', 'zh-Hant': '自今天起' },
  newRecord: { en: 'New record', es: 'Nuevo récord', de: 'Neuer Rekord', 'zh-Hans': '新纪录', 'zh-Hant': '新紀錄' },
  tapTwice: { en: 'Tap twice to reset', es: 'Toca dos veces para reiniciar', de: 'Zweimal tippen zum Zurücksetzen', 'zh-Hans': '轻触两次即重置', 'zh-Hant': '輕觸兩次即重置' },
  again: { en: 'Tap again to reset', es: 'Toca otra vez para reiniciar', de: 'Noch einmal tippen zum Zurücksetzen', 'zh-Hans': '再轻触一次即重置', 'zh-Hant': '再輕觸一次即重置' },
  wasReset: { en: 'Reset · tap to undo', es: 'Reiniciado · toca para deshacer', de: 'Zurückgesetzt · tippen zum Rückgängigmachen', 'zh-Hans': '已重置 · 轻触撤销', 'zh-Hant': '已重置 · 輕觸復原' },
  wasStarted: { en: 'Started · tap to undo', es: 'Empezado · toca para deshacer', de: 'Gestartet · tippen zum Rückgängigmachen', 'zh-Hans': '已开始 · 轻触撤销', 'zh-Hant': '已開始 · 輕觸復原' },
  startTap: { en: 'Tap to start counting today', es: 'Toca para empezar a contar hoy', de: 'Tippen, um heute mit dem Zählen zu beginnen', 'zh-Hans': '轻触即从今天开始计数', 'zh-Hant': '輕觸即從今天開始計數' },
  startOptions: { en: 'Set the day it began in the options', es: 'Pon en las opciones el día en que empezó', de: 'Lege in den Optionen den Tag fest, an dem es begann', 'zh-Hans': '请在选项中设置开始日期', 'zh-Hant': '請在選項中設定開始日期' },
  demoName: { en: 'Days without sugar', es: 'Días sin azúcar', de: 'Tage ohne Zucker', 'zh-Hans': '无糖天数', 'zh-Hant': '無糖天數' },
} satisfies Record<string, Localized>;

/** The sample counter of the gallery: 23 days without sugar, the record 41, reset three times. */
export function demoStreak(now: number, locale = 'en'): { name: string; marks: Marks } {
  const name = localize(T.demoName, locale);
  return { name, marks: { ...EMPTY, streaks: { [keyOf(name)]: { start: now - 23 * DAY, best: 41, bestEnd: now - 60 * DAY, resets: 3, at: now - 23 * DAY } } } };
}

type Ctx = RenderContext<Opts, { name: string; marks: Marks } | undefined>;

/** The options and marks to paint: the sample ones in the editor while the counter has nothing of its own. */
function subject(ctx: Pick<Ctx, 'options' | 'sources' | 'data' | 'preview' | 'now' | 'locale'>): { o: Pick<Opts, 'name' | 'since'>; marks: Marks } {
  const marks = marksOf(ctx.sources);
  const own = ctx.options.name.trim() || ctx.options.since.trim() || marks.streaks[keyOf(ctx.options.name)];
  const demo = own ? undefined : (ctx.data ?? (ctx.preview ? demoStreak(ctx.now, ctx.locale) : undefined));
  return demo ? { o: { name: demo.name, since: '' }, marks: demo.marks } : { o: ctx.options, marks };
}

/** The line under the count: since when, the record, the resets; the ones that fit. */
function details(ctx: Ctx, st: StreakNow, showRecord: boolean): { text: string; record?: boolean }[] {
  const parts: { text: string; record?: boolean }[] = [];
  parts.push({ text: st.days === 0 ? ctx.t(T.sinceToday) : ctx.t(T.since).replace('{d}', shortDate(st.start!, ctx.locale, ctx.now)) });
  if (showRecord && st.record) parts.push({ text: ctx.t(T.newRecord), record: true });
  else if (showRecord && st.best > 0) parts.push({ text: ctx.plural(st.best, W.record) });
  if (st.resets > 0) parts.push({ text: ctx.plural(st.resets, W.resets) });
  return parts;
}

export const dayswithout = defineWidget<typeof OPTIONS, { name: string; marks: Marks } | undefined, StreakView>({
  id: 'dayswithout',
  name: { en: 'Days without', es: 'Días sin', de: 'Tage ohne', 'zh-Hans': '无……天数', 'zh-Hant': '無……天數' },
  description: {
    en: 'How many days since the last time (an incident, a cigarette, sugar) and the record to beat. Two taps reset it when it happens again; a third undoes it.',
    es: 'Cuántos días desde la última vez (un incidente, un cigarrillo, el azúcar) y el récord que batir. Dos toques lo reinician cuando vuelve a pasar; un tercero lo deshace.',
    de: 'Wie viele Tage seit dem letzten Mal (ein Vorfall, eine Zigarette, Zucker) und der Rekord, den es zu schlagen gilt. Zweimal tippen setzt zurück, wenn es wieder passiert; ein drittes Mal macht es rückgängig.',
    'zh-Hans': '距离上一次（事故、香烟、吃糖）已有多少天，以及要打破的纪录。再次发生时轻触两次即重置，第三次轻触可撤销。',
    'zh-Hant': '距離上一次（事故、香菸、吃糖）已有多少天，以及要打破的紀錄。再次發生時輕觸兩次即重置，第三次輕觸可復原。',
  },
  icon: 'calendar-check',
  category: 'time',
  tags: ['magicmirror', 'dates', 'motivation'],
  size: { min: { w: 160, h: 90 }, preferred: { w: 360, h: 240 } },
  options: OPTIONS,
  sources: [MARKS],
  redraw: 'minute',
  viewMs: 8_000,
  // A reset is kept and shared on every screen: a tap that acts (touch mode "all").
  tapActs: true,
  tap: (ctx) => {
    const v = ctx.view;
    if (isUndo(v)) {
      undoReset(ctx.dataDir, ctx.options.name, v, ctx.now);
      return { view: null };
    }
    const st = streakNow(ctx.options, marksOf(ctx.sources), ctx.now);
    // Not counting yet: one tap starts it (nothing to lose).
    if (st.start !== undefined && v !== 'confirm') return { view: 'confirm' };
    const before = resetStreak(ctx.dataDir, ctx.options, ctx.now);
    return { view: { undo: before ?? null, at: ctx.now, ...(st.start === undefined ? { started: true } : {}) } };
  },
  render(g, ctx) {
    const { box, theme, view } = ctx;
    const c = theme.colors;
    const { o, marks } = subject(ctx);
    const st = streakNow(o, marks, ctx.now);
    const caption = o.name.trim();
    // What the last line says: the answer to a tap, or how to reset where taps reach.
    const hint = view === 'confirm' ? { text: ctx.t(T.again), color: c.warn, bold: true } : isUndo(view) ? { text: ctx.t(view.started ? T.wasStarted : T.wasReset), color: c.info, bold: true } : ctx.touch && st.start !== undefined ? { text: ctx.t(T.tapTwice), color: c.inkFaint, bold: false } : undefined;
    if (view === 'confirm') {
      g.strokeStyle = c.warn;
      g.lineWidth = 2;
      g.strokeRect(box.x + 1, box.y + 1, box.w - 2, box.h - 2);
    }

    if (st.start === undefined) {
      // Not counting yet: what it counts, and how to start.
      const size = Math.round(clamp(Math.min(box.h * 0.16, box.w / 12), 11, 34));
      let y = box.y + size * 1.1;
      if (caption) {
        line(g, ctx, caption, box.x, y, box.w, { size, color: c.ink, bold: true });
        y += size * 1.5;
      }
      const msg = ctx.t(ctx.touch ? T.startTap : T.startOptions);
      const ms = Math.round(size * 0.8);
      for (const l of ctx.kit.wrapLines(g, msg, box.w, Math.max(1, Math.floor((box.y + box.h - y + ms) / (ms * 1.35))), { size: ms, family: theme.fonts.sans })) {
        line(g, ctx, l, box.x, y, box.w, { size: ms, color: c.inkDim });
        y += ms * 1.35;
      }
      return;
    }

    const num = count(st.days!, ctx.locale);
    const unit = ctx.plural(st.days!, W.days);
    const numColor = st.record ? c.ok : c.ink;
    const parts = details(ctx, st, ctx.options.showRecord);
    const showBar = ctx.options.showRecord && st.best > 0;
    const frac = showBar ? st.days! / st.best : 0;
    const barColors = (h: number) => [isInk(theme) ? mix(c.bg, c.ink, 0.18) : mix(c.surface, c.ink, 0.14), st.record ? (isInk(theme) ? c.ink : c.ok) : isInk(theme) ? mix(c.bg, c.ink, 0.6) : c.accent, h] as const;
    const joined = (n: number) => parts.slice(0, n).map((p) => p.text).join(' · ');
    /** Draws the detail parts that fit in `w` at `size` on one line; the record part in its colour. */
    const drawDetails = (x: number, y: number, w: number, size: number, from = 0, to = parts.length) => {
      let n = to;
      while (n > from + 1 && measure(g, ctx, parts.slice(from, n).map((p) => p.text).join(' · '), { size }) > w) n--;
      let cx = x;
      parts.slice(from, n).forEach((p, i) => {
        const text = (i > 0 ? ' · ' : '') + p.text;
        cx += line(g, ctx, text, cx, y, x + w - cx, { size, color: p.record ? (isInk(theme) ? c.ink : c.ok) : c.inkDim, bold: !!p.record });
      });
      return n;
    };

    // Chinese is drawn larger than asked on small panels (to stay legible): never ask for it that small.
    const minText = /^(zh|ja|ko)/i.test(ctx.locale) ? 14 : 10;
    const wide = box.w >= box.h * 2.6;
    if (wide) {
      // The count at the left, as tall as the box allows; what it counts and the rest at its right.
      let ns = Math.round(Math.min(box.h * 0.72, 300));
      const unitOf = (s: number) => Math.round(s * 0.36);
      const blockW = (s: number) => measure(g, ctx, num, { size: s, bold: true }) + s * 0.12 + measure(g, ctx, unit, { size: unitOf(s) });
      while (ns > 14 && blockW(ns) > box.w * 0.42) ns--;
      const base = box.y + box.h / 2 + ns * 0.36;
      ctx.kit.drawTracked(g, num, box.x, base, { size: ns, family: theme.fonts.sansBold, color: numColor });
      const nw = measure(g, ctx, num, { size: ns, bold: true });
      line(g, ctx, unit, box.x + nw + ns * 0.12, base, box.w, { size: unitOf(ns), color: c.inkDim });
      const x = box.x + blockW(ns) + Math.max(12, ns * 0.3);
      const w = box.x + box.w - x;
      const capS = caption ? fit(g, ctx, caption, w, Math.round(clamp(box.h * 0.2, 12, 72)), Math.round(clamp(box.h * 0.13, 11, 40)), true) : 0;
      const ds = Math.round(clamp(box.h * 0.11, minText, 40));
      const hs = Math.round(clamp(box.h * 0.1, minText, 34));
      const barH = Math.round(clamp(box.h * 0.045, 3, 16));
      // From the top of the block down: caption, details, bar, hint; the last ones go first when it is short.
      const rows: [string, number][] = [];
      if (caption) rows.push(['caption', capS * 1.3]);
      rows.push(['details', ds * 1.45]);
      if (showBar) rows.push(['bar', barH + ds * 0.7]);
      if (hint) rows.push(['hint', hs * 1.5]);
      const total = () => rows.reduce((a, r) => a + r[1], 0);
      // Short: the hint first (unless it answers a tap), then the bar, then the details (never all but the count).
      for (const k of [view === undefined ? 'hint' : '', 'bar', caption ? 'details' : '']) {
        if (total() <= box.h) break;
        const i = rows.findIndex((r) => r[0] === k);
        if (i >= 0) rows.splice(i, 1);
      }
      let y = box.y + Math.max(0, (box.h - total()) / 2);
      for (const [kind, h] of rows) {
        if (kind === 'caption') line(g, ctx, caption, x, y + capS, w, { size: capS, color: c.ink, bold: true });
        if (kind === 'details') drawDetails(x, y + ds, w, ds);
        if (kind === 'bar') {
          const [track, fill] = barColors(barH);
          bar(g, x, y + ds * 0.35, Math.min(w, 900), barH, frac, track, fill);
        }
        if (kind === 'hint' && hint) line(g, ctx, hint.text, x, y + hs * 1.05, w, { size: hs, color: hint.color, bold: hint.bold });
        y += h;
      }
      return;
    }

    // Stacked: what it counts, the count, the details, the bar to the record, the hint; centred when there's room to spare.
    const capS = caption ? Math.round(clamp(Math.min(box.h * 0.12, box.w / 10), 11, 44)) : 0;
    const ds = Math.round(clamp(Math.min(box.h * 0.075, box.w / 18), minText, 32));
    const hs = Math.round(clamp(Math.min(box.h * 0.07, box.w / 20), minText, 28));
    const barH = Math.round(clamp(box.h * 0.03, 3, 12));
    // Two detail lines when one won't hold them all.
    const oneLine = measure(g, ctx, joined(parts.length), { size: ds }) <= box.w;
    const items: { kind: 'caption' | 'd1' | 'd2' | 'bar' | 'hint'; h: number }[] = [];
    if (caption) items.push({ kind: 'caption', h: capS * 1.35 });
    items.push({ kind: 'd1', h: ds * 1.45 });
    if (!oneLine && parts.length > 1) items.push({ kind: 'd2', h: ds * 1.45 });
    if (showBar) items.push({ kind: 'bar', h: barH + ds * 0.9 });
    if (hint) items.push({ kind: 'hint', h: hs * 1.55 });
    const minNum = Math.max(18, box.h * 0.3);
    const used = () => items.reduce((a, i) => a + i.h, 0);
    // Short of room for a readable count: the hint first (unless it answers a tap), then the bar, the second line, the first.
    for (const k of [view === undefined ? 'hint' : '', 'bar', 'd2', 'd1'] as const) {
      if (box.h - used() >= minNum) break;
      const i = items.findIndex((x) => x.kind === k);
      if (i >= 0) items.splice(i, 1);
    }
    const free = box.h - used();
    let ns = Math.round(Math.min(free / 1.12, box.h * 0.55, 320));
    const us = (s: number) => Math.round(s * 0.4);
    while (ns > 12 && measure(g, ctx, num, { size: ns, bold: true }) + ns * 0.12 + measure(g, ctx, unit, { size: us(ns) }) > box.w) ns--;
    const numH = ns * 1.12;
    let y = box.y + Math.max(0, (box.h - used() - numH) / 2);
    const take = (kind: string) => items.find((i) => i.kind === kind);
    const cap = take('caption');
    if (cap) {
      line(g, ctx, caption, box.x, y + capS * 1.02, box.w, { size: fit(g, ctx, caption, box.w, capS, Math.max(10, Math.round(capS * 0.7)), true), color: c.ink, bold: true });
      y += cap.h;
    }
    const base = y + ns * 0.98;
    ctx.kit.drawTracked(g, num, box.x, base, { size: ns, family: theme.fonts.sansBold, color: numColor });
    line(g, ctx, unit, box.x + measure(g, ctx, num, { size: ns, bold: true }) + ns * 0.12, base, box.w, { size: us(ns), color: c.inkDim });
    y += numH;
    let drawn = 0;
    for (const it of items) {
      if (it.kind === 'caption') continue;
      if (it.kind === 'd1') drawn = drawDetails(box.x, y + ds * 1.05, box.w, ds, 0, take('d2') ? 1 : parts.length);
      if (it.kind === 'd2') drawDetails(box.x, y + ds * 1.05, box.w, ds, drawn);
      if (it.kind === 'bar') {
        const [track, fill] = barColors(barH);
        bar(g, box.x, y + ds * 0.45, box.w, barH, frac, track, fill);
      }
      if (it.kind === 'hint' && hint) line(g, ctx, hint.text, box.x, y + hs * 1.15, box.w, { size: hs, color: hint.color, bold: hint.bold });
      y += it.h;
    }
  },
  demo: ({ now, locale }) => ({ data: demoStreak(now, locale) }),
});
