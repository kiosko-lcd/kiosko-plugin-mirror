/**
 * Earthquakes nearby. Inspired by MMM-EarthquakeAlerts, over the EMSC FDSN
 * service (no key), which also collects the small ones that national feeds
 * often leave out.
 *
 * On the left, a polar map with home at the centre and every quake at its
 * distance and bearing, bigger the stronger and brighter the more recent; on
 * the right, the latest ones with magnitude, where (the nearest town, from
 * OpenStreetMap) and when.
 */
import { defineWidget, drawEmpty, hanScript, listLayout, listOptions, moreLabel, placeOf, t, type Localized } from '@kiosko/sdk';
import { clamp, fmt, noPlace, placeOptions, USER_AGENT, within } from './util.ts';

export interface Quake {
  id: string;
  time: number;
  mag: number;
  lat: number;
  lon: number;
  depth: number;
  km: number;
  bearing: number;
  place: string | null;
}

export interface QuakesData {
  quakes: Quake[];
  radiusKm: number;
}

const R = 6371;
const rad = (d: number) => (d * Math.PI) / 180;

/** Distance (km) and bearing (degrees from north) from `a` to `b`. */
export function distanceBearing(a: { lat: number; lon: number }, b: { lat: number; lon: number }): { km: number; bearing: number } {
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  const km = 2 * R * Math.asin(Math.sqrt(h));
  const y = Math.sin(dLon) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(dLon);
  return { km, bearing: ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360 };
}

// Chinese names the eight points with characters (東/东 the only one that differs between scripts).
const POINTS: Localized[] = [
  { en: 'N', es: 'N', 'zh-Hant': '北', 'zh-Hans': '北', de: 'N' },
  { en: 'NE', es: 'NE', 'zh-Hant': '東北', 'zh-Hans': '东北', de: 'NO' },
  { en: 'E', es: 'E', 'zh-Hant': '東', 'zh-Hans': '东', de: 'O' },
  { en: 'SE', es: 'SE', 'zh-Hant': '東南', 'zh-Hans': '东南', de: 'SO' },
  { en: 'S', es: 'S', 'zh-Hant': '南', 'zh-Hans': '南', de: 'S' },
  { en: 'SW', es: 'SO', 'zh-Hant': '西南', 'zh-Hans': '西南', de: 'SW' },
  { en: 'W', es: 'O', 'zh-Hant': '西', 'zh-Hans': '西', de: 'W' },
  { en: 'NW', es: 'NO', 'zh-Hant': '西北', 'zh-Hans': '西北', de: 'NW' },
];

/** "N", "NE", "SW"… (Spanish uses O for west: "SO", "NO"; German O for east: "NO", "SO"; Chinese 東北, 西南…). */
export function compass(bearing: number, tr: (text: Localized) => string): string {
  return tr(POINTS[Math.round(bearing / 45) % 8]!);
}

interface EmscFeature {
  id: string;
  properties: { time: string; mag: number; lat: number; lon: number; depth: number };
}

/** EMSC's, with distance and bearing from home, newest first. */
export function parseEmsc(json: { features?: EmscFeature[] }, home: { lat: number; lon: number }): Quake[] {
  return (json.features ?? [])
    .map((f) => {
      const p = f.properties;
      return { id: f.id, time: Date.parse(p.time), mag: p.mag, lat: p.lat, lon: p.lon, depth: Math.abs(p.depth), ...distanceBearing(home, p), place: null };
    })
    .filter((q) => Number.isFinite(q.time) && Number.isFinite(q.mag))
    .sort((a, b) => b.time - a.time);
}

/** Names already looked up, by rounded coordinates (Nominatim asks for at most one query per second). */
const names = new Map<string, string | null>();

/**
 * Nominatim's `accept-language` for the user: the bare language, but
 * Chinese with its script and region first, or a Taiwan reader gets
 * mainland names (and the other way round).
 */
export function placeLanguages(locale: string): string {
  switch (hanScript(locale)) {
    case 'Hant':
      return 'zh-Hant,zh-TW,zh';
    case 'Hant-HK':
      return 'zh-Hant,zh-HK,zh';
    case 'Hans':
      return 'zh-Hans,zh-CN,zh';
    default:
      return locale.split(/[-_]/)[0] || 'en';
  }
}

async function placeName(lat: number, lon: number, locale: string, tr: (text: Localized) => string, signal: AbortSignal): Promise<string | null> {
  const lang = placeLanguages(locale);
  const key = `${lang}:${lat.toFixed(2)},${lon.toFixed(2)}`;
  if (names.has(key)) return names.get(key)!;
  await new Promise((r) => setTimeout(r, 1100));
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=10&accept-language=${encodeURIComponent(lang)}`, {
      headers: { 'User-Agent': USER_AGENT },
      signal: within(signal, 10_000),
    });
    if (!res.ok) return null; // Not cached: retried on the next round.
    const j = (await res.json()) as { name?: string; error?: string; address?: Record<string, string> };
    const a = j.address ?? {};
    const name = j.error ? tr({ en: 'at sea', es: 'en el mar', 'zh-Hant': '海上', 'zh-Hans': '海上', de: 'auf See' }) : (a.village ?? a.town ?? a.city ?? a.municipality ?? j.name ?? null);
    if (names.size > 500) names.clear();
    names.set(key, name);
    return name;
  } catch {
    return null;
  }
}

/** Colour by magnitude: what nobody feels, what you feel and what scares. */
function magColor(mag: number, colors: { inkDim: string; info: string; warn: string; alert: string }): string {
  return mag >= 4 ? colors.alert : mag >= 3 ? colors.warn : mag >= 2.5 ? colors.info : colors.inkDim;
}

export const earthquakes = defineWidget({
  id: 'earthquakes',
  name: { en: 'Earthquakes nearby', es: 'Terremotos cercanos', 'zh-Hant': '附近地震', 'zh-Hans': '附近地震', de: 'Erdbeben in der Nähe' },
  description: {
    en: 'Recent earthquakes around you (EMSC) on a polar map, with magnitude, place and time. Hidden when there are none (you can change that).',
    es: 'Los terremotos recientes a tu alrededor (EMSC) en un mapa polar, con magnitud, lugar y hora. Se oculta si no hay ninguno (se puede cambiar).',
    'zh-Hant': '在極座標地圖上顯示你周圍的近期地震（EMSC），附規模、地點與時間。沒有地震時會隱藏（可以更改）。',
    'zh-Hans': '在极坐标地图上显示你周围的近期地震（EMSC），附震级、地点和时间。没有地震时会隐藏（可以更改）。',
    de: 'Aktuelle Erdbeben rund um dich (EMSC) auf einer Polarkarte, mit Magnitude, Ort und Zeit. Ausgeblendet, wenn es keine gibt (lässt sich ändern).',
  },
  icon: 'activity',
  category: 'info',
  tags: ['magicmirror', 'seismic'],
  size: { min: { w: 280, h: 140 }, preferred: { w: 600, h: 300 } },
  options: t.object({
    radiusKm: t.integer({ default: 150, min: 20, max: 2000, step: 10, unit: 'km', label: { en: 'Radius', es: 'Radio', 'zh-Hant': '半徑', 'zh-Hans': '半径', de: 'Radius' } }),
    days: t.integer({ default: 30, min: 1, max: 365, unit: 'd', label: { en: 'Days back', es: 'Días hacia atrás', 'zh-Hant': '回溯天數', 'zh-Hans': '回溯天数', de: 'Tage zurück' } }),
    minMagnitude: t.number({ default: 1.5, min: 0, max: 9, step: 0.1, label: { en: 'Minimum magnitude', es: 'Magnitud mínima', 'zh-Hant': '最小規模', 'zh-Hans': '最小震级', de: 'Mindestmagnitude' } }),
    ...listOptions({ rows: 4 }),
    ...placeOptions(),
  }),
  intervalMs: 15 * 60_000,
  redraw: 'minute',
  async fetch({ options, now, location, locale, signal, t: tr }): Promise<QuakesData> {
    const at = placeOf(options, location);
    if (!at) throw noPlace();
    const home = { lat: at.latitude, lon: at.longitude };
    const start = new Date(now - options.days * 86_400_000).toISOString().slice(0, 19);
    const url = `https://www.seismicportal.eu/fdsnws/event/1/query?format=json&lat=${home.lat}&lon=${home.lon}&maxradius=${(options.radiusKm / 111.2).toFixed(3)}&minmag=${options.minMagnitude}&start=${start}&limit=200`;
    const res = await fetch(url, { signal: within(signal, 15_000) });
    // With none in the window, FDSN answers 204.
    if (res.status === 204) return { quakes: [], radiusKm: options.radiusKm };
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const quakes = parseEmsc((await res.json()) as { features?: EmscFeature[] }, home);
    // Place names for the rows a list can show: Nominatim allows one lookup a second, so 12 at most (8 when rows fit the tile).
    for (const q of quakes.slice(0, Math.min(12, options.rows || 8))) q.place = await placeName(q.lat, q.lon, locale, tr, signal);
    return { quakes, radiusKm: options.radiusKm };
  },
  // Before the first reading there is nothing to say; with one and no quakes, it's the user's switch.
  visible: ({ data }) => Boolean(data),
  empty: ({ data }) => !data?.quakes.length,
  hideWhenEmpty: true,
  render(g, ctx) {
    const { options, data, now, box, theme, kit, locale, t: tr, fmt: f } = ctx;
    if (!data) return;
    if (!data.quakes.length) return drawEmpty(g, ctx, tr({ en: `No earthquakes in ${options.days} d`, es: `Sin terremotos en ${options.days} d`, 'zh-Hant': `${options.days} 天內無地震`, 'zh-Hans': `${options.days} 天内无地震`, de: `Keine Erdbeben in ${options.days} T.` }));
    const { colors, fonts } = theme;
    const { quakes, radiusKm } = data;
    const maxAge = options.days * 86_400_000;
    const mag = (m: number) => fmt(m, locale, 1);

    // Map beside the list on wide tiles, above it on tall ones, left out
    // when there's no room for both.
    let list = { ...box };
    let map: { cx: number; cy: number; r: number } | null = null;
    const ns = Math.round(clamp(Math.min(box.w, box.h) * 0.05, 10, 32));
    const side = Math.min(box.h, box.w * 0.42);
    if (box.h >= box.w * 0.9) {
      const d = Math.min(box.w, box.h * 0.48);
      if (d > 90) {
        map = { cx: box.x + box.w / 2, cy: box.y + d / 2 + ns / 2, r: d / 2 - ns / 2 - 2 };
        const ly = box.y + d + 10;
        list = { x: box.x, y: ly, w: box.w, h: box.y + box.h - ly };
      }
    } else if (box.w - side > 200 && side > 70) {
      map = { cx: box.x + side / 2, cy: box.y + box.h / 2 + ns / 2, r: Math.min(side / 2, (box.h - ns) / 2) - 3 };
      const lx = box.x + side + clamp(side * 0.1, 12, 60);
      list = { x: lx, y: box.y, w: box.x + box.w - lx, h: box.h };
    }
    if (map) {
      const { cx, cy, r } = map;
      g.strokeStyle = colors.surfaceEdge;
      g.lineWidth = 1;
      // A ring every 50 km, or every quarter of the radius when that's too many.
      const step = radiusKm / 50 <= 6 ? 50 : radiusKm / 4;
      for (let km = step; km <= radiusKm + 0.1; km += step) {
        g.beginPath();
        g.arc(cx, cy, (r * km) / radiusKm, 0, Math.PI * 2);
        g.stroke();
      }
      kit.drawTracked(g, 'N', cx, cy - r - 2, { size: ns, family: fonts.sans, color: colors.inkFaint, align: 'center' });
      // Old ones first, so the recent ones end up on top.
      const dot = r / 146;
      for (const q of [...quakes].reverse()) {
        const d = (r * Math.min(q.km, radiusKm)) / radiusKm;
        const a = rad(q.bearing);
        const fresh = 1 - Math.min(1, (now - q.time) / maxAge);
        g.globalAlpha = 0.25 + 0.75 * fresh;
        g.fillStyle = magColor(q.mag, colors);
        g.beginPath();
        g.arc(cx + d * Math.sin(a), cy - d * Math.cos(a), Math.max(1.5, (2 + (q.mag - 1) * 3.5) * dot), 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
      g.fillStyle = colors.ink;
      g.fillRect(cx - 3, cy - 3, 6, 6);
    }

    // List: the latest, with magnitude, place, distance and when; what doesn't fit, summed up in the last line.
    const plan = listLayout(list, quakes.length, options, { sizes: { detailed: { min: 30, max: box.h >= box.w * 1.6 ? 100 : 72 } }, moreH: Math.round(clamp(list.h * 0.12, 16, Math.max(30, list.h * 0.06))) });
    const rowH = plan.rowH;
    // As tall as the rows, while a place and how long ago still fit beside the magnitude.
    const tall = Math.min(rowH, list.w / 3.4);
    const ms = Math.round(tall * 0.55), ps = Math.round(tall * 0.4), meta = Math.round(Math.max(tall * 0.28, 10));
    // On long rows, when it was goes at the right.
    const long = list.w >= rowH * 8;
    const magW = kit.measureTracked(g, mag(8.8), { size: ms, family: fonts.sansBold });
    const shown = quakes.slice(0, plan.shown);
    shown.forEach((q, i) => {
      const y = plan.rows[i]!.y + rowH * 0.62;
      const col = magColor(q.mag, colors);
      kit.drawTracked(g, mag(q.mag), list.x, y, { size: ms, family: fonts.sansBold, color: col === colors.inkDim ? colors.ink : col });
      const tx = list.x + magW + ms * 0.3;
      const ago = f.ago(q.time);
      const tw = list.x + list.w - tx - (long ? kit.drawTracked(g, ago, list.x + list.w, y - rowH * 0.1, { size: ps, family: fonts.sans, color: colors.inkDim, align: 'right' }) + ps : 0);
      const distance = `${Math.round(q.km)} km ${compass(q.bearing, tr)}`;
      const place = q.place ?? distance;
      kit.drawTracked(g, kit.truncate(g, place, tw, { size: ps, family: fonts.sans }), tx, y - rowH * 0.1, { size: ps, family: fonts.sans, color: colors.ink });
      const line = long ? (q.place ? distance : '') : `${q.place ? `${distance} · ` : ''}${ago}`;
      if (line) kit.drawTracked(g, kit.truncate(g, line, tw, { size: meta, family: fonts.sans }), tx, y + meta * 1.05, { size: meta, family: fonts.sans, color: colors.inkDim });
    });
    if (plan.more) {
      // "+N more", and the strongest and the whole count, which say more about a quiet month.
      const strongest = quakes.reduce((a, b) => (b.mag > a.mag ? b : a));
      const s = `${moreLabel(plan.hidden, tr)} · ${tr({ en: `strongest ${mag(strongest.mag)} · ${quakes.length} in ${options.days} d`, es: `el mayor, ${mag(strongest.mag)} · ${quakes.length} en ${options.days} d`, 'zh-Hant': `最強 ${mag(strongest.mag)} · ${options.days} 天內 ${quakes.length} 次`, 'zh-Hans': `最强 ${mag(strongest.mag)} · ${options.days} 天内 ${quakes.length} 次`, de: `stärkstes ${mag(strongest.mag)} · ${quakes.length} in ${options.days} T.` })}`;
      const m = plan.more;
      const size = Math.max(10, Math.round(m.h * 0.62));
      const font = { size, family: fonts.sans, color: colors.inkDim };
      kit.drawTracked(g, kit.truncate(g, s, m.w, font), m.x, m.y + (m.h + size * 0.7) / 2, font);
    }
  },
  demo: ({ now }) => {
    const h = 3_600_000;
    const q = (id: string, ageH: number, mag: number, km: number, bearing: number, place: string | null): Quake => ({ id, time: now - ageH * h, mag, lat: 0, lon: 0, depth: 8, km, bearing, place });
    return {
      data: {
        radiusKm: 150,
        quakes: [
          q('d1', 2.4, 2.1, 46, 38, null),
          q('d2', 19, 3.2, 112, 205, null),
          q('d3', 53, 1.7, 23, 290, null),
          q('d4', 130, 1.9, 87, 140, null),
          q('d5', 260, 2.6, 131, 75, null),
          q('d6', 410, 1.6, 64, 330, null),
        ],
      } satisfies QuakesData,
    };
  },
});
