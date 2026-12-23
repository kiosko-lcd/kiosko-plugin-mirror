// The colours on light, dark and e-ink themes: what is written has to read.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { createBaseContext, defaultsOf, themeById } from '@kiosko/sdk';
import { contrast, readable } from './draw.ts';
import { drawHome, isLightMap, mapLook } from './map.ts';
import { rainmap } from './rainmap.ts';
import { trafficmap } from './trafficmap.ts';

test('readable: 4.5:1 on any ground, and a colour that reads already stays', () => {
  for (const ground of ['#FFFFFF', '#F4F1EA', '#C8C8C8', '#0B0F14'])
    for (const c of ['#3FCB7E', '#9BD45A', '#F2D230', '#FFB020', '#B05CFF', '#000000', '#FFFFFF'])
      assert.ok(contrast(readable(c, ground), ground) >= 4.5, `${c} on ${ground}`);
  assert.equal(readable('#FFB020', '#0B0F14'), '#FFB020');
});

test('the home marker and the captions read on both maps, in every theme', () => {
  for (const id of ['midnight', 'paper', 'ink'])
    for (const light of [false, true]) {
      const look = mapLook(light), g = createCanvas(40, 40).getContext('2d');
      drawHome(g, themeById(id), look, 20, 20, 9);
      assert.ok(contrast(String(g.strokeStyle), look.against) >= 4.5, `home in ${id}, light ${light}`);
      for (const c of [look.ink, look.dim]) assert.ok(contrast(c, look.ground) >= 4.5, `${c}, light ${light}`);
    }
  const img = {};
  assert.equal(isLightMap({}, themeById('paper')), true, 'the sample follows the theme');
  assert.equal(isLightMap({ img, light: false }, themeById('paper')), false, 'a picture is as it was made');
});

test('the maps are fetched light on a light theme, dark on a dark one and when Kiosko does not tell', async (t) => {
  const c = createCanvas(256, 256);
  c.getContext('2d').fillStyle = '#F2EFE9';
  c.getContext('2d').fillRect(0, 0, 256, 256);
  const png = new Uint8Array(c.toBuffer('image/png')), clear = new Uint8Array(createCanvas(256, 256).toBuffer('image/png'));
  const urls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: Parameters<typeof fetch>[0]) => {
    const url = String(input);
    urls.push(url);
    if (url.includes('/copyrights/')) return Response.json({ copyrightsCaption: '©TomTom' });
    if (url.includes('weather-maps')) return Response.json({ host: 'https://radar.test', radar: { past: [{ time: 1, path: '/a' }] } });
    return new Response(url.includes('radar.test') || url.includes('/flow/') ? clear : png);
  });
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = await mkdtemp(join(tmpdir(), 'mirror-map-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const base = { ...createBaseContext({ now: 123, location: { latitude: 40.4, longitude: -3.7 } }), cacheDir: dir, dataDir: dir, canvas: { createCanvas, loadImage }, signal: new AbortController().signal, timeoutMs: 120_000, sources: {} };
  const size = (dark: boolean) => ({ width: 600, height: 440, zoom: 1, dark });
  const pixel = (data: { img?: { getContext(k: '2d'): { getImageData(x: number, y: number, w: number, h: number): { data: ArrayLike<number> } } } }) => data.img!.getContext('2d').getImageData(330, 200, 1, 1).data[0]!;
  // The dark one first: the light one comes from the same tiles on disk.
  for (const [dark, light] of [[true, false], [false, true], [undefined, false]] as const) {
    const at = dark === undefined ? {} : { size: size(dark) };
    const rain = await rainmap.fetch!({ ...base, ...at, options: defaultsOf(rainmap.options!) });
    assert.equal(rain.light, light);
    assert.equal(pixel(rain as never) > 128, light, `rain map, dark ${dark}`);
    urls.length = 0;
    const traffic = await trafficmap.fetch!({ ...base, ...at, options: { ...defaultsOf(trafficmap.options!), apiKey: 'k' } });
    assert.equal(traffic.light, light);
    const tiles = urls.filter((u) => u.includes('/raster/tile/'));
    assert.ok(tiles.length && tiles.every((u) => u.endsWith(u.includes('/flow/') ? `style=${light ? 'light' : 'dark'}` : `style=street-${light ? 'light' : 'dark'}`)));
  }
});
