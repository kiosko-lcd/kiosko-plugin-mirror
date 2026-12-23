/**
 * Live traffic flow around the configured place, using TomTom's raster
 * basemap and traffic tiles. The free tier requires an API key.
 */
import { defineWidget, placeOf, PluginError, t, type Box, type Canvas, type Graphics, type RenderContext } from '@kiosko/sdk';
import { drawHome, isLightMap, mapLook } from './map.ts';
import { tilesAround, worldPx } from './rainmap.ts';
import { clamp, noPlace, placeOptions, USER_AGENT, within } from './util.ts';

const OUT_W = 660, OUT_H = 400, SCALE = 1.5;
const MAX_LAT = 85.05112878;
// A plain array, not a Buffer: this module is evaluated when the browser demo starts, and a browser has
// no `Buffer` (the demo died with "Buffer is not defined"). Use Buffer only inside functions.
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export interface TrafficData {
  img?: Canvas;
  /** The map was made light, for a light theme. */
  light?: boolean;
  time: number;
  credit: string;
}

async function request(path: string, key: string, signal: AbortSignal): Promise<Response> {
  const res = await fetch(`https://api.tomtom.com${path}`, {
    headers: { 'User-Agent': USER_AGENT, 'TomTom-Api-Key': key },
    signal: within(signal, 10_000),
  });
  if (!res.ok) throw new Error(`TomTom HTTP ${res.status}`);
  return res;
}

async function tile(path: string, key: string, signal: AbortSignal): Promise<Buffer> {
  const buf = Buffer.from(await (await request(path, key, signal)).arrayBuffer());
  if (buf.length < PNG_SIGNATURE.length || !PNG_SIGNATURE.every((b, i) => buf[i] === b)) {
    throw new Error('TomTom returned an invalid PNG tile');
  }
  return buf;
}

function drawSampleTraffic(g: Graphics, box: Box, kit: RenderContext<unknown, unknown>['kit'], ground: string): void {
  g.save();
  g.beginPath();
  g.rect(box.x, box.y, box.w, box.h);
  g.clip();
  g.fillStyle = ground;
  g.fillRect(box.x, box.y, box.w, box.h);
  const rnd = kit.rng(37);
  for (let i = 0; i < 13; i++) {
    g.strokeStyle = i % 4 === 0 ? '#e22503' : i % 3 === 0 ? '#db9200' : '#118845';
    g.lineWidth = Math.max(2, box.h * 0.012);
    g.beginPath();
    g.moveTo(box.x + rnd() * box.w, box.y);
    g.bezierCurveTo(box.x + rnd() * box.w, box.y + box.h / 3, box.x + rnd() * box.w, box.y + box.h * 2 / 3, box.x + rnd() * box.w, box.y + box.h);
    g.stroke();
  }
  g.restore();
}

export const trafficmap = defineWidget({
  id: 'trafficmap',
  name: { en: 'Traffic map', es: 'Mapa de tráfico', 'zh-Hant': '交通地圖', 'zh-Hans': '路况地图', de: 'Verkehrskarte' },
  description: {
    en: 'Live traffic flow around your place on a TomTom map, dark or light like the theme.',
    es: 'Tráfico en tiempo real alrededor de tu ubicación sobre un mapa de TomTom, oscuro o claro como el tema.',
    'zh-Hant': '在 TomTom 地圖上顯示你所在地周圍的即時車流，深淺隨主題。',
    'zh-Hans': '在 TomTom 地图上显示你所在地周围的实时路况，深浅随主题。',
    de: 'Der Verkehrsfluss rund um deinen Standort live auf einer TomTom-Karte, dunkel oder hell wie das Design.',
  },
  icon: 'car',
  category: 'info',
  tags: ['traffic', 'map', 'roads'],
  size: { min: { w: 200, h: 140 }, preferred: { w: 600, h: 440 } },
  options: t.object({
    apiKey: t.string({
      default: '', secret: true,
      label: { en: 'TomTom API key', es: 'Clave API de TomTom', 'zh-Hant': 'TomTom API 金鑰', 'zh-Hans': 'TomTom API 密钥', de: 'TomTom-API-Schlüssel' },
      help: { en: 'Create a free account at tomtom.com and enable Map Display and Traffic APIs.', es: 'Crea una cuenta gratuita en tomtom.com y habilita las API Map Display y Traffic.', 'zh-Hant': '在 tomtom.com 建立免費帳號，並啟用 Map Display 和 Traffic API。', 'zh-Hans': '在 tomtom.com 注册免费账号，并启用 Map Display 和 Traffic API。', de: 'Lege ein kostenloses Konto auf tomtom.com an und aktiviere die APIs Map Display und Traffic.' },
    }),
    zoom: t.integer({
      default: 12, min: 8, max: 16,
      label: { en: 'Zoom', es: 'Zoom', 'zh-Hant': '縮放', 'zh-Hans': '缩放', de: 'Zoom' },
      help: { en: 'Higher numbers show a smaller area in more detail.', es: 'Un número mayor muestra una zona más pequeña con más detalle.', 'zh-Hant': '數字越大，顯示的範圍越小、細節越多。', 'zh-Hans': '数字越大，显示的范围越小、细节越多。', de: 'Höhere Zahlen zeigen einen kleineren Bereich mit mehr Details.' },
    }),
    ...placeOptions(),
  }),
  intervalMs: 10 * 60_000,
  // For `size.dark`: the map matches the theme.
  fetchSize: true,
  async fetch({ options, location, canvas, signal, now, size: tileSize }): Promise<TrafficData> {
    const at = placeOf(options, location);
    if (!at) throw noPlace();
    const key = options.apiKey.trim();
    if (!key) {
      throw new PluginError({
        en: 'Set a TomTom API key in the traffic map options',
        es: 'Pon una clave de API de TomTom en las opciones del mapa de tráfico',
        'zh-Hant': '請在交通地圖的選項中設定 TomTom API 金鑰',
        'zh-Hans': '请在路况地图的选项中设置 TomTom API 密钥',
        de: 'Lege einen TomTom-API-Schlüssel in den Optionen der Verkehrskarte fest',
      });
    }
    if (!Number.isFinite(at.latitude) || !Number.isFinite(at.longitude) || Math.abs(at.latitude) > 90 || Math.abs(at.longitude) > 180) {
      throw new PluginError({
        en: 'Invalid traffic map coordinates',
        es: 'Coordenadas del mapa de tráfico no válidas',
        'zh-Hant': '交通地圖的座標無效',
        'zh-Hans': '路况地图的坐标无效',
        de: 'Ungültige Koordinaten für die Verkehrskarte',
      });
    }

    const light = tileSize?.dark === false;
    const style = light ? 'light' : 'dark';
    const zoom = options.zoom;
    const center = worldPx(clamp(at.latitude, -MAX_LAT, MAX_LAT), at.longitude, zoom);
    const n = 2 ** zoom;
    const tiles = tilesAround(center.x, center.y, OUT_W / SCALE, OUT_H / SCALE).filter((t) => t.y >= 0 && t.y < n);
    const [caption, images] = await Promise.all([
      request('/maps/orbis/copyrights/caption?apiVersion=2', key, signal).then((res) => res.json() as Promise<{ copyrightsCaption?: unknown }>),
      Promise.all(tiles.map(async (t) => {
        const x = ((t.x % n) + n) % n;
        const coords = `${zoom}/${x}/${t.y}`;
        const [base, flow] = await Promise.all([
          tile(`/maps/orbis/display/raster/tile/${coords}?apiVersion=2&style=street-${style}`, key, signal),
          tile(`/maps/orbis/traffic/flow/raster/tile/${coords}?apiVersion=2&style=${style}`, key, signal),
        ]);
        return { ...t, base: await canvas.loadImage(base), flow: await canvas.loadImage(flow) };
      })),
    ]);
    if (typeof caption.copyrightsCaption !== 'string' || !caption.copyrightsCaption.trim()) {
      throw new Error('TomTom returned no map attribution');
    }
    const out = canvas.createCanvas(OUT_W, OUT_H);
    const ctx = out.getContext('2d');
    ctx.fillStyle = mapLook(light).ground;
    ctx.fillRect(0, 0, OUT_W, OUT_H);
    for (const image of images) {
      const x = image.dx * SCALE, y = image.dy * SCALE, size = 256 * SCALE;
      ctx.drawImage(image.base, x, y, size, size);
      ctx.drawImage(image.flow, x, y, size, size);
    }
    return { img: out, light, time: now, credit: caption.copyrightsCaption };
  },
  render(g, { data, box, theme, kit, fmt, t: tr }) {
    if (!data) return;
    const look = mapLook(isLightMap(data, theme));
    if (data.img) {
      const k = Math.max(box.w / OUT_W, box.h / OUT_H);
      const sw = box.w / k, sh = box.h / k;
      g.drawImage(data.img, (OUT_W - sw) / 2, (OUT_H - sh) / 2, sw, sh, box.x, box.y, box.w, box.h);
    } else {
      drawSampleTraffic(g, box, kit, look.ground);
    }
    drawHome(g, theme, look, box.x + box.w / 2, box.y + box.h / 2, clamp(box.h * 0.03, 5, 9));
    const size = Math.round(clamp(box.h * 0.07, 11, 24));
    const creditSize = Math.round(clamp(size * 0.55, 9, 13));
    g.fillStyle = `rgba(${look.band},0.70)`;
    g.fillRect(box.x, box.y + box.h - size - creditSize - 12, box.w, size + creditSize + 12);
    kit.drawTracked(g, `${tr({ en: 'traffic', es: 'tráfico', 'zh-Hant': '交通', 'zh-Hans': '路况', de: 'Verkehr' })} ${fmt.time(data.time)}`, box.x + 8, box.y + box.h - creditSize - 8, { size, family: theme.fonts.mono, color: look.ink });
    kit.drawTracked(g, data.credit, box.x + 8, box.y + box.h - 4, { size: creditSize, family: theme.fonts.sans, color: look.ink });
  },
  demo: ({ now }) => ({ data: { time: now, credit: '©TomTom, ©OpenStreetMap' } satisfies TrafficData }),
});
