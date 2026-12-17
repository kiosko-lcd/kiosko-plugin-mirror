// The countdown's days since, the "days without" counter and the upkeep list:
// what they count, what they say, the taps (two to reset or mark done, one to
// undo) with the marks file in a folder, and that they stay in their box at
// every size, theme and language.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createBaseContext, defaultsOf, DEFAULT_WORKDAY, type Theme } from '@kiosko/sdk';
import { renderWidget, tapWidget, widgetState } from '@kiosko/sdk/testing';
import { countdown, countdownRows } from './countdown.ts';
import { dayswithout, resetStreak, streakNow } from './dayswithout.ts';
import { EMPTY, MARKS, readMarks, type Marks } from './marks.ts';
import { PANEL_FONTS, panelTheme, SERIF_FONTS, serifTheme } from './test-helpers.ts';
import { choresDue, choresShown, markDone, upkeep, type ChoreTask } from './upkeep.ts';

const at = (iso: string) => new Date(iso).getTime();
const DAY = 86_400_000;
const now = at('2026-12-08T10:30:00');
const on = (m: Marks) => ({ [MARKS]: m });
const folder = () => mkdtempSync(join(tmpdir(), 'mirror-counters-'));

/** Taps a widget the way Kiosko does, with a data folder (tapWidget gives none). */
async function tap(w: typeof dayswithout | typeof upkeep, o: { options: Record<string, unknown>; sources: Record<string, unknown>; view?: unknown; dir: string; at: number; y?: number; size?: { w: number; h: number } }) {
  const box = { x: 0, y: 0, w: o.size?.w ?? 400, h: o.size?.h ?? 300 };
  const y = o.y ?? box.h / 2;
  const options = { ...defaultsOf(w.options!), ...o.options };
  return w.tap!({
    ...createBaseContext({ now: o.at, dataDir: o.dir }),
    options: options as never,
    data: undefined,
    sources: o.sources,
    working: true,
    ...(o.view !== undefined ? { view: o.view as never } : {}),
    event: { kind: 'tap', x: box.w / 2, y, fx: 0.5, fy: y / box.h, at: o.at, changedMs: 60_000 },
    box,
    signal: new AbortController().signal,
    canvas: {} as never,
  });
}

test('countdown: a date gone by counts the days since when it says so; in years on its anniversaries; nearest to today first', () => {
  const rows = countdownRows(
    [
      { name: 'Holidays', date: '2026-12-20' },
      { name: 'Deadline gone', date: '2026-12-01' },
      { name: 'Moved', date: '2026-12-05', showDaysSince: true },
      { name: 'Quit smoking', date: '2024-12-08', showDaysSince: true },
      { name: 'Started the job', date: '2026-08-30', showDaysSince: true },
      { name: 'Yesterday', date: '2026-12-07', showDaysSince: true },
      { name: 'Birthday', date: '1990-12-07', yearly: true, showDaysSince: true },
    ],
    now,
  );
  assert.deepEqual(
    rows.map((r) => [r.name, r.days, r.since, r.years, r.milestone]),
    [
      ['Yesterday', 1, true, 0, false],
      ['Moved', 3, true, 0, false],
      ['Holidays', 12, false, 0, false],
      ['Started the job', 100, true, 0, true],
      ['Birthday', 364, false, 0, false],
      ['Quit smoking', 730, true, 2, true],
    ],
  );
  const options = { events: [{ name: 'Quit smoking', date: '2024-12-08', yearly: false, showDaysSince: true }, { name: 'Moved', date: '2026-12-05', yearly: false, showDaysSince: true }, { name: 'Tomorrow', date: '2026-12-09', yearly: false, showDaysSince: false }] };
  const r = renderWidget(countdown, { now, options, locale: 'es', size: { w: 400, h: 300 } });
  for (const t of ['mañana', 'Tomorrow', '3', 'días desde', 'Moved', '2', 'años desde', 'Quit smoking']) assert.ok(r.texts.includes(t), `${t} in ${r.texts.join(' | ')}`);
  const en = renderWidget(countdown, { now: now + 2 * DAY, options, locale: 'en' });
  assert.ok(en.texts.includes('days since') && en.texts.includes('5') && en.texts.includes('732') && !en.texts.includes('Tomorrow'), en.texts.join(' | '));
  // Past and not counting: empty, as before.
  assert.equal(widgetState(countdown, 'empty', { now, options: { events: [{ name: 'Gone', date: '2026-12-01', yearly: false, showDaysSince: false }] } }), true);
  assert.equal(widgetState(countdown, 'empty', { now, options: { events: [{ name: 'Gone', date: '2026-12-01', yearly: false, showDaysSince: true }] } }), false);
});

test('days without: from the reset or the day in the options, the later; the record is the longest run before this one', () => {
  const key = 'days without sugar';
  const marks: Marks = { ...EMPTY, streaks: { [key]: { start: at('2026-11-20T21:15:00'), best: 12, resets: 2, at: 0 } } };
  assert.deepEqual(streakNow({ name: 'Days without sugar', since: '' }, marks, now), { start: at('2026-11-20T21:15:00'), days: 18, best: 12, resets: 2, record: true });
  assert.equal(streakNow({ name: 'days  WITHOUT sugar', since: '2026-12-01' }, marks, now).days, 7, 'the later of the two');
  assert.equal(streakNow({ name: 'x', since: '2026-11-01' }, marks, now).days, 37);
  assert.equal(streakNow({ name: 'x', since: '2027-01-01' }, marks, now).start, undefined, 'a day still to come doesn’t start it');
  assert.equal(streakNow({ name: 'x', since: '' }, EMPTY, now).start, undefined);
});

test('days without: one tap asks, the second resets (the run becomes the record if longest), a third undoes; the first ever tap starts it', async () => {
  const dir = folder();
  try {
    const options = { name: 'Days without an incident', since: '2026-10-01' };
    const src = () => on(readMarks(dir));
    assert.deepEqual(await tap(dayswithout, { options, sources: src(), dir, at: now }), { view: 'confirm' });
    assert.deepEqual(readMarks(dir), EMPTY, 'nothing written on the first tap');
    const done = await tap(dayswithout, { options, sources: src(), view: 'confirm', dir, at: now });
    assert.deepEqual(done, { view: { undo: null, at: now } }, 'a reset (counting from the day in the options), not a start');
    let s = readMarks(dir).streaks['days without an incident']!;
    assert.deepEqual([s.start, s.best, s.bestEnd, s.resets], [now, 68, now, 1], '68 days from 1 October');
    assert.equal(streakNow(options, readMarks(dir), now + 2 * DAY).days, 2);
    // A shorter run doesn't beat it.
    const later = now + 5 * DAY;
    await tap(dayswithout, { options, sources: src(), view: 'confirm', dir, at: later });
    s = readMarks(dir).streaks['days without an incident']!;
    assert.deepEqual([s.start, s.best, s.resets], [later, 68, 2]);
    // Undone: as it was before that reset.
    assert.deepEqual(await tap(dayswithout, { options, sources: src(), view: { undo: { start: now, best: 68, bestEnd: now, resets: 1, at: now }, at: later }, dir, at: later + 3000 }), { view: null });
    s = readMarks(dir).streaks['days without an incident']!;
    assert.deepEqual([s.start, s.best, s.resets], [now, 68, 1]);
    // Not counting yet (no day in the options, no tap before): one tap starts it.
    const fresh = { name: 'Days without coffee', since: '' };
    const started = await tap(dayswithout, { options: fresh, sources: src(), dir, at: now });
    assert.deepEqual(started, { view: { undo: null, at: now, started: true } });
    assert.deepEqual(streakNow(fresh, readMarks(dir), now), { start: now, days: 0, best: 0, resets: 0, record: false });
    // …and its undo takes it back to nothing.
    await tap(dayswithout, { options: fresh, sources: src(), view: { undo: null, at: now }, dir, at: now + 1000 });
    assert.equal(readMarks(dir).streaks['days without coffee'], undefined);
    // A reset straight through the helper: the first run of a counter set by date.
    const before = resetStreak(dir, { name: 'Days without rain', since: '2026-12-01' }, now);
    assert.equal(before, undefined);
    assert.equal(readMarks(dir).streaks['days without rain']!.best, 7);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('days without: what it says, the views of a tap, and nothing started yet', () => {
  const marks: Marks = { ...EMPTY, streaks: { 'días sin azúcar': { start: at('2026-11-20T09:00:00'), best: 41, resets: 3, at: 0 } } };
  const say = (o: { options?: Record<string, unknown>; view?: unknown; touch?: boolean; locale?: string; m?: Marks; size?: { w: number; h: number } }) =>
    renderWidget(dayswithout, { now, data: undefined, sources: on(o.m ?? marks), options: { name: 'Días sin azúcar', ...o.options }, locale: o.locale ?? 'es', ...(o.view !== undefined ? { view: o.view } : {}), ...(o.touch ? { touch: true } : {}), size: o.size ?? { w: 360, h: 240 } }).texts;
  const plain = say({});
  for (const t of ['Días sin azúcar', '18', 'días', 'desde el 20 nov']) assert.ok(plain.includes(t), `${t} in ${plain.join(' | ')}`);
  // After the date or starting a line of their own, as the panel's fonts leave room.
  for (const t of ['Récord: 41 días', '3 reinicios']) assert.ok(plain.some((p) => p.replace(/^ · /, '') === t), `${t} in ${plain.join(' | ')}`);
  assert.ok(!plain.includes('Toca dos veces para reiniciar'), 'no hint where taps don’t reach');
  assert.ok(say({ touch: true }).includes('Toca dos veces para reiniciar'));
  assert.ok(say({ touch: true, view: 'confirm' }).includes('Toca otra vez para reiniciar'));
  assert.ok(say({ touch: true, view: { undo: null, at: now, started: true } }).includes('Empezado · toca para deshacer'));
  assert.ok(say({ touch: true, view: { undo: null, at: now } }).includes('Reiniciado · toca para deshacer'));
  assert.ok(say({ options: { showRecord: false } }).every((t) => !t.includes('Récord')));
  // Beating it.
  const record = say({ m: { ...EMPTY, streaks: { 'días sin azúcar': { start: at('2026-10-01T09:00:00'), best: 41, resets: 3, at: 0 } } } });
  assert.ok(record.includes('68') && record.includes(' · Nuevo récord'), record.join(' | '));
  // Reset today.
  const today = say({ m: { ...EMPTY, streaks: { 'días sin azúcar': { start: now - 3_600_000, best: 41, resets: 4, at: 0 } } }, locale: 'en' });
  assert.ok(today.includes('0') && today.includes('days') && today.includes('since today'), today.join(' | '));
  assert.ok(say({ m: { ...EMPTY, streaks: { 'días sin azúcar': { start: now - DAY, best: 0, resets: 0, at: 0 } } }, locale: 'de' }).includes('Tag'), 'one day');
  // Nothing started: how to start, with touch and without.
  assert.match(say({ m: EMPTY, touch: true }).join(' '), /Toca para empezar a contar hoy/);
  assert.match(say({ m: EMPTY }).join(' '), /Pon en las opciones el día en que empezó/);
  // Unconfigured in the editor: the sample counter.
  const demo = renderWidget(dayswithout, { now, locale: 'de', preview: true, data: undefined, sources: {} }).texts;
  assert.ok(demo.includes('Tage ohne Zucker') && demo.includes('23'), demo.join(' | '));
});

const TASKS: ChoreTask[] = [
  { name: 'Water filter', every: 2, unit: 'months', last: '2026-09-28' },
  { name: 'Descale the coffee machine', every: 6, unit: 'weeks', last: '2026-10-28' },
  { name: 'Smoke alarm battery', every: 1, unit: 'years' },
  { name: 'Boiler service', every: 1, unit: 'years', last: '2026-02-10' },
  { name: 'Cooker hood filter', every: 30, unit: 'days', last: '2026-11-12' },
  { name: '', every: 3, unit: 'days' },
];

test('upkeep: due from the last time done (a tap or the day in the options, the later); late, never done, then soonest', () => {
  const due = choresDue(TASKS, EMPTY, now);
  assert.deepEqual(
    due.map((c) => [c.name, c.days]),
    [
      ['Water filter', -10],
      ['Smoke alarm battery', undefined],
      ['Descale the coffee machine', 1],
      ['Cooker hood filter', 4],
      ['Boiler service', 64],
    ],
  );
  assert.deepEqual(choresShown(TASKS, EMPTY, now, 7).map((c) => c.name), ['Water filter', 'Smoke alarm battery', 'Descale the coffee machine', 'Cooker hood filter']);
  assert.deepEqual(choresShown(TASKS, EMPTY, now, 0).map((c) => c.name), ['Water filter', 'Smoke alarm battery']);
  // Done with a tap yesterday: not due for two months.
  const marks: Marks = { ...EMPTY, chores: { 'water filter': { done: now - DAY, at: now - DAY } } };
  const w = choresDue(TASKS, marks, now).find((c) => c.name === 'Water filter')!;
  assert.equal(w.days, 61);
  assert.equal(widgetState(upkeep, 'empty', { now, options: { tasks: TASKS.slice(3, 4), aheadDays: 7 }, sources: on(EMPTY) }), true);
  assert.equal(widgetState(upkeep, 'empty', { now, options: { tasks: TASKS, aheadDays: 7 }, sources: on(EMPTY) }), false);
});

test('upkeep: what it says, one line or two', () => {
  const opts = { tasks: TASKS, aheadDays: 7 };
  const r = renderWidget(upkeep, { now, data: undefined, sources: on(EMPTY), options: opts, locale: 'es', size: { w: 440, h: 300 } }); // two lines a row with the panel's own fonts
  for (const t of ['10', 'días de retraso', 'Water filter', 'Cada 2 meses · hecha el 28 sept', 'pendiente', 'Cada año · sin hacer aún', 'mañana', '4', 'días']) assert.ok(r.texts.includes(t), `${t} in ${r.texts.join(' | ')}`);
  const small = renderWidget(upkeep, { now, data: undefined, sources: on(EMPTY), options: { ...opts, rows: 2 }, locale: 'en', size: { w: 300, h: 110 } });
  assert.ok(small.texts.includes('days late') && !small.texts.some((t) => t.startsWith('Every')), small.texts.join(' | '));
  assert.ok(small.texts.includes('+2 more'));
  const zh = renderWidget(upkeep, { now, data: undefined, sources: on(EMPTY), options: opts, locale: 'zh-TW', size: { w: 400, h: 300 } });
  assert.ok(zh.texts.includes('天前到期') && zh.texts.includes('待辦') && zh.texts.includes('每 2 個月 · 上次 9月28日'), zh.texts.join(' | '));
  const none = renderWidget(upkeep, { now, data: undefined, sources: on(EMPTY), options: { tasks: TASKS.slice(3, 4), aheadDays: 7 }, locale: 'de' });
  assert.ok(none.texts.includes('Nichts fällig'));
});

test('upkeep: a tap on a chore asks, a second on it marks it done today, a third undoes; elsewhere, the tile’s', async () => {
  const dir = folder();
  try {
    const options = { tasks: TASKS, aheadDays: 7, rows: 4 };
    const src = () => on(readMarks(dir));
    // Four rows of 75 px: the first is the water filter.
    const first = await tap(upkeep, { options, sources: src(), dir, at: now, y: 30 });
    assert.deepEqual(first, { view: { confirm: 'water filter' } });
    // A second tap on another chore asks about that one instead.
    assert.deepEqual(await tap(upkeep, { options, sources: src(), view: first!.view, dir, at: now, y: 110 }), { view: { confirm: 'smoke alarm battery' } });
    const done = await tap(upkeep, { options, sources: src(), view: first!.view, dir, at: now, y: 30 });
    assert.deepEqual(done, { view: { undo: { key: 'water filter', name: 'Water filter', before: null, at: now } } });
    assert.equal(readMarks(dir).chores['water filter']!.done, now);
    assert.deepEqual(choresShown(TASKS, readMarks(dir), now, 7).map((c) => c.name), ['Smoke alarm battery', 'Descale the coffee machine', 'Cooker hood filter']);
    // The undo card says which and when next.
    const card = renderWidget(upkeep, { now, data: undefined, sources: src(), options, view: done!.view, locale: 'en' }).texts;
    assert.ok(card.includes('Done: Water filter') && card.includes('Next time: Feb 8, 2027') && card.includes('Tap to undo'), card.join(' | '));
    assert.deepEqual(await tap(upkeep, { options, sources: src(), view: done!.view, dir, at: now + 2000 }), { view: null });
    assert.equal(readMarks(dir).chores['water filter'], undefined);
    // Under the rows (nothing there) without a question: the tile's; with one: back to the list.
    const two = { tasks: TASKS.slice(0, 2), aheadDays: 7, rows: 4 };
    assert.deepEqual(await tap(upkeep, { options: two, sources: src(), dir, at: now, y: 290 }), { pass: true });
    assert.deepEqual(await tap(upkeep, { options: two, sources: src(), view: { confirm: 'water filter' }, dir, at: now, y: 290 }), { view: null });
    // Straight through the helper: what it replaced, for the undo.
    markDone(dir, 'boiler service', now);
    assert.deepEqual(markDone(dir, 'boiler service', now + 1), { done: now, at: now });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  // Without a data folder (a check), a tap still answers.
  assert.deepEqual(await tapWidget(upkeep, { fx: 0.5, fy: 0.1 }, { now }), { view: { confirm: 'change the water filter' } });
});

/** Where the cards paint outside their box, with the system's fonts or with the given theme's. */
function spills(themeOf: (id: string) => string | Theme = (id) => id): string[] {
  const sizes = [
    { w: 160, h: 90 },
    { w: 240, h: 100 },
    { w: 320, h: 240 },
    { w: 200, h: 400 },
    { w: 360, h: 240 },
    { w: 600, h: 800 },
    { w: 800, h: 200 },
    { w: 1920, h: 462 },
    { w: 1920, h: 120 },
  ];
  const themes = ['midnight', 'paper', 'ink'];
  const locales = ['en', 'es', 'de', 'zh-CN', 'zh-TW'];
  const streak: Marks = { ...EMPTY, streaks: { 'days without an incident at work': { start: now - 1234 * DAY, best: 1500, resets: 12, at: 0 } } };
  const cases: [string, typeof dayswithout | typeof upkeep | typeof countdown, Record<string, unknown>][] = [
    ['counter', dayswithout, { options: { name: 'Days without an incident at work' }, sources: on(streak) }],
    ['counter, record, confirm', dayswithout, { options: { name: 'x', since: '2020-01-01' }, sources: on({ ...EMPTY, streaks: { x: { start: 0, best: 30, resets: 1, at: 0 } } }), view: 'confirm', touch: true }],
    ['counter, undo', dayswithout, { options: { name: 'Days without an incident at work' }, sources: on(streak), view: { undo: null, at: now }, touch: true }],
    ['counter, not started', dayswithout, { options: { name: 'Days without an incident at work' }, sources: on(EMPTY), touch: true }],
    ['counter, no name', dayswithout, { options: { since: '2026-12-01' }, sources: on(EMPTY), touch: true }],
    ['upkeep', upkeep, { options: { tasks: TASKS, aheadDays: 30 }, sources: on(EMPTY), touch: true }],
    ['upkeep, asking', upkeep, { options: { tasks: TASKS, aheadDays: 30 }, sources: on(EMPTY), view: { confirm: 'smoke alarm battery' } }],
    ['upkeep, done', upkeep, { options: { tasks: TASKS }, sources: on({ ...EMPTY, chores: { 'water filter': { done: now, at: now } } }), view: { undo: { key: 'water filter', name: 'Water filter', before: null, at: now } } }],
    ['countdown, since', countdown, { options: { events: [{ name: 'Quit smoking', date: '2020-12-08', yearly: false, showDaysSince: true }, { name: 'Moved', date: '2026-12-02', yearly: false, showDaysSince: true }, { name: 'Yesterday', date: '2026-12-07', yearly: false, showDaysSince: true }] } }],
  ];
  const spills: string[] = [];
  let i = 0;
  for (const [name, w, o] of cases)
    for (const size of sizes) {
      const theme = themes[i % themes.length]!;
      const locale = locales[i++ % locales.length]!;
      const r = renderWidget(w, { now, size, theme: themeOf(theme), locale, data: undefined, ...o });
      if (r.error || r.outside > 0) spills.push(`${name} ${size.w}×${size.h} ${theme} ${locale}: ${r.error ?? `${r.outside} px out`}`);
    }
  void DEFAULT_WORKDAY;
  return spills;
}

test('they stay in their box, at every size, theme, language and view', () => {
  assert.deepEqual(spills(), []);
});

// Text is kept in by its ink, not its advance: some letters paint on their start or before it (a "T", a "J").
test('and with the panel’s own fonts, the same on every system', { skip: PANEL_FONTS ? false : 'DejaVu not found' }, () => {
  assert.deepEqual(spills(panelTheme), []);
});

// And with another font's letters: a serif "y" reaches back past its start ("yesterday").
test('and with a serif font, as some systems fall back to', { skip: SERIF_FONTS ? false : 'DejaVu not found' }, () => {
  assert.deepEqual(spills(serifTheme), []);
});

test('the counter’s reset and a chore done are kept and shared: taps that act (tapActs), as the store and the screens are told', () => {
  assert.equal(dayswithout.tapActs, true);
  assert.equal(upkeep.tapActs, true);
  // The boolean of a countdown date and the counter's date don't share a name.
  const countdownEvent = (countdown.options!.props as Record<string, { item?: { props: Record<string, unknown> } }>).events!.item!.props;
  assert.ok('showDaysSince' in countdownEvent && !('since' in countdownEvent));
  assert.ok('since' in (dayswithout.options!.props as Record<string, unknown>));
  assert.ok('aheadDays' in (upkeep.options!.props as Record<string, unknown>));
});
