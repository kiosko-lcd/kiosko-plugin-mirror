// The cards in tiles far from their preferred shape: columns on a bar,
// whole texts in a column, nothing outside the box.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderWidget } from '@kiosko/sdk/testing';
import { airquality } from './airquality.ts';
import { flow } from './columns.ts';
import { compliments } from './compliments.ts';
import { countdown } from './countdown.ts';
import { earthquakes } from './earthquakes.ts';
import { nowplaying } from './nowplaying.ts';
import { onthisday } from './onthisday.ts';
import { tasks } from './tasks.ts';
import { upkeep } from './upkeep.ts';

const now = Date.parse('2026-11-05T10:42:00');
const COLUMN = { w: 430, h: 1200 };

test('on a bar the rows go in columns; `rows` still says how many', () => {
  const spec = { sizes: { 'one-line': { min: 24, max: 76 } } };
  const bar = flow({ x: 0, y: 0, w: 1880, h: 390 }, 6, { rows: 4 }, spec);
  assert.equal(bar.slots.length, 4);
  assert.equal(bar.hidden, 2);
  assert.equal(new Set(bar.slots.map((s) => s.x)).size, 2);
  assert.equal(new Set(flow({ x: 0, y: 0, w: 400, h: 300 }, 6, { rows: 4 }, spec).slots.map((s) => s.x)).size, 1);
});

test('in a column no text is cut', () => {
  for (const w of [tasks, countdown, onthisday]) {
    const cut = renderWidget(w, { now, size: COLUMN, locale: 'en', preview: true }).texts.filter((t) => t.endsWith('…'));
    assert.deepEqual(cut, [], w.id);
  }
});

test('a bar and a column: nothing outside the box, in every language', () => {
  for (const w of [airquality, compliments, countdown, earthquakes, nowplaying, onthisday, tasks, upkeep])
    for (const size of [{ w: 1500, h: 350 }, COLUMN])
      for (const locale of ['en', 'es', 'de', 'zh-Hans', 'zh-Hant']) {
        const r = renderWidget(w, { now, size, locale, preview: true });
        assert.deepEqual([r.error, r.outside], [undefined, 0], `${w.id} ${size.w}x${size.h} ${locale}`);
      }
});
