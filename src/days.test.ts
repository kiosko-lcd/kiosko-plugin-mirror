// Days as people count them, and the marks file the counters and chores keep:
// written whole and atomically, capped, read again by the source when it changes.
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { addPeriod, anniversary, calendarDays, count, parseDay, shortDate } from './days.ts';
import { EMPTY, FILE, keyOf, MAX_ENTRIES, readMarks, watchMarks, writeMark, type Marks } from './marks.ts';

const at = (iso: string) => new Date(iso).getTime();
const day = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

test('calendar days: by the wall clock, across a change of summer time, either way', () => {
  assert.equal(calendarDays(at('2026-10-10T23:30:00'), at('2026-10-11T00:10:00')), 1);
  assert.equal(calendarDays(at('2026-10-11T00:10:00'), at('2026-10-10T23:30:00')), -1);
  assert.equal(calendarDays(at('2026-03-28T12:00:00'), at('2026-03-30T12:00:00')), 2, 'over the night the clocks go forward (in Europe)');
  assert.equal(calendarDays(at('2026-10-24T12:00:00'), at('2026-10-26T12:00:00')), 2, 'and back');
  assert.equal(parseDay('2026-11-02'), at('2026-11-02T00:00:00'));
  assert.equal(parseDay('2026-11-02T18:30:00'), at('2026-11-02T00:00:00'));
  assert.equal(parseDay(''), null);
  assert.equal(parseDay('soon'), null);
});

test('periods: days and weeks; months and years keep the day, or the month’s last', () => {
  const jan31 = at('2027-01-31T15:00:00');
  assert.equal(day(addPeriod(jan31, 10, 'days')), '2027-02-10');
  assert.equal(day(addPeriod(jan31, 2, 'weeks')), '2027-02-14');
  assert.equal(day(addPeriod(jan31, 1, 'months')), '2027-02-28');
  assert.equal(day(addPeriod(at('2028-01-31T09:00:00'), 1, 'months')), '2028-02-29', 'a leap year');
  assert.equal(day(addPeriod(jan31, 3, 'months')), '2027-04-30');
  assert.equal(day(addPeriod(at('2028-02-29T09:00:00'), 1, 'years')), '2029-02-28');
  assert.equal(day(addPeriod(at('2026-11-15T09:00:00'), 18, 'months')), '2028-05-15');
});

test('anniversaries in whole years (29 February on the 28th), counts and short dates in each language', () => {
  assert.equal(anniversary(at('2024-03-15T00:00:00'), at('2026-03-15T20:00:00')), 2);
  assert.equal(anniversary(at('2024-03-15T00:00:00'), at('2026-03-16T08:00:00')), 0);
  assert.equal(anniversary(at('2024-02-29T00:00:00'), at('2027-02-28T08:00:00')), 3);
  assert.equal(anniversary(at('2026-03-15T00:00:00'), at('2026-03-15T20:00:00')), 0, 'the day itself is no anniversary');
  assert.deepEqual([count(999, 'en'), count(1234, 'en'), count(1234, 'es'), count(12345, 'es'), count(1234, 'de')], ['999', '1,234', '1234', '12.345', '1.234']);
  const now = at('2026-12-08T10:00:00');
  assert.equal(shortDate(at('2026-09-12T00:00:00'), 'en', now), 'Sep 12');
  assert.equal(shortDate(at('2026-09-12T00:00:00'), 'es', now), '12 sept');
  assert.equal(shortDate(at('2025-09-12T00:00:00'), 'de', now), '12. Sept. 2025');
  assert.equal(shortDate(at('2026-09-12T00:00:00'), 'zh-CN', now), '9月12日');
});

test('the marks: one file, written whole and atomically, entries capped; nothing without a folder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mirror-marks-'));
  try {
    assert.deepEqual(readMarks(dir), EMPTY);
    writeMark(dir, 'streaks', keyOf('  Days  without SUGAR '), 1000, () => ({ start: 1000, best: 0, resets: 0 }));
    writeMark(dir, 'chores', keyOf('Water filter'), 2000, () => ({ done: 2000 }));
    const m = readMarks(dir);
    assert.deepEqual(Object.keys(m.streaks), ['days without sugar']);
    assert.deepEqual(m.chores['water filter'], { done: 2000, at: 2000 });
    assert.deepEqual(readdirSync(dir), [FILE], 'no temporary file left behind');
    // The same entry back: nothing written.
    const before = readFileSync(join(dir, FILE), 'utf8');
    writeMark(dir, 'chores', 'water filter', 9000, (cur) => cur);
    assert.equal(readFileSync(join(dir, FILE), 'utf8'), before);
    // Removed.
    writeMark(dir, 'chores', 'water filter', 9000, () => undefined);
    assert.deepEqual(readMarks(dir).chores, {});
    for (let i = 0; i < MAX_ENTRIES + 5; i++) writeMark(dir, 'chores', `chore ${i}`, 10_000 + i, () => ({ done: i }));
    const kept = Object.keys(readMarks(dir).chores);
    assert.equal(kept.length, MAX_ENTRIES);
    assert.ok(!kept.includes('chore 0') && kept.includes(`chore ${MAX_ENTRIES + 4}`), 'the oldest go first');
    assert.equal(Object.keys(readMarks(dir).streaks).length, 1, 'the other kind untouched');
    // A broken file reads as empty, and the next write mends it.
    writeFileSync(join(dir, FILE), '{"v":1,"streaks":');
    assert.deepEqual(readMarks(dir), EMPTY);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.deepEqual(writeMark('', 'chores', 'x', 1, () => ({ done: 1 })), EMPTY);
});

test('the source reads the file when it starts and again when a tap changes it, on every screen', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mirror-marks-'));
  const seen: Marks[] = [];
  const stop = watchMarks(dir, (m) => seen.push(m));
  try {
    assert.deepEqual(seen, [EMPTY]);
    writeMark(dir, 'chores', 'boiler', 5000, () => ({ done: 5000 }));
    for (let i = 0; i < 100 && seen.length < 2; i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal(seen.at(-1)!.chores.boiler!.done, 5000);
  } finally {
    stop();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('where watching fails (no inotify left, a network folder), a tap still reaches every screen of this process', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mirror-marks-'));
  const seen: Marks[] = [];
  const broken = (() => {
    throw new Error('ENOSPC: System limit for number of file watchers reached');
  }) as unknown as typeof import('node:fs').watch;
  const logged: string[] = [];
  const stop = watchMarks(dir, (m) => seen.push(m), (m) => logged.push(m), broken);
  try {
    assert.match(logged[0]!, /ENOSPC/);
    writeMark(dir, 'chores', 'boiler', 5000, () => ({ done: 5000 }));
    for (let i = 0; i < 50 && seen.length < 2; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(seen.at(-1)!.chores.boiler!.done, 5000, 'told by the write itself');
  } finally {
    stop();
    rmSync(dir, { recursive: true, force: true });
  }
});
