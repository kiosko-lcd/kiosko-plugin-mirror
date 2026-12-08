/**
 * Cards in the spirit of MagicMirror² modules, ported from aimonitor: a
 * countdown (and the days since), "days without…" with its record, the
 * upkeep chores due, phrases for the time of day, today's to-dos, what's
 * playing, on this day, air quality, earthquakes nearby, rain radar and
 * traffic.
 */
import { definePlugin } from '@kiosko/sdk';
import { airquality } from './airquality.ts';
import { compliments } from './compliments.ts';
import { countdown } from './countdown.ts';
import { dayswithout } from './dayswithout.ts';
import { earthquakes } from './earthquakes.ts';
import { marksSource } from './marks.ts';
import { nowplaying } from './nowplaying.ts';
import { onthisday } from './onthisday.ts';
import { rainmap } from './rainmap.ts';
import { tasks } from './tasks.ts';
import { trafficmap } from './trafficmap.ts';
import { upkeep } from './upkeep.ts';

export { airquality, compliments, countdown, dayswithout, earthquakes, marksSource, nowplaying, onthisday, rainmap, tasks, trafficmap, upkeep };

export default definePlugin({
  id: 'mirror',
  name: { en: 'Mirror cards', es: 'Tarjetas Mirror', 'zh-Hant': 'Mirror 卡片', 'zh-Hans': 'Mirror 卡片', de: 'Mirror-Karten' },
  version: '0.3.0',
  languages: ['en', 'es', 'zh-Hant', 'zh-Hans', 'de'],
  sdk: '^0.2.24',
  permissions: {
    network: ['air-quality-api.open-meteo.com', 'www.seismicportal.eu', 'api.rainviewer.com', 'tile.openstreetmap.org', 'nominatim.openstreetmap.org', '*.wikipedia.org', 'api.tomtom.com'],
    exec: ['gdbus', 'glab'],
    devices: ['mpris'],
  },
  description: {
    en: 'MagicMirror²-style cards: countdown and days since, days without, upkeep, compliments, today and tomorrow, now playing, on this day, air quality, earthquakes, rain radar and traffic.',
    es: 'Tarjetas al estilo de MagicMirror²: cuenta atrás y días desde, días sin, mantenimiento, frases, hoy y mañana, lo que suena, tal día como hoy, calidad del aire, terremotos, radar de lluvia y tráfico.',
    'zh-Hant': 'MagicMirror² 風格的卡片：倒數與已過天數、無……天數、定期保養、讚美、今天與明天、正在播放、歷史上的今天、空氣品質、地震、降雨雷達與交通。',
    'zh-Hans': 'MagicMirror² 风格的卡片：倒计时与已过天数、无……天数、定期保养、夸夸、今天和明天、正在播放、历史上的今天、空气质量、地震、降雨雷达和路况。',
    de: 'Karten im Stil von MagicMirror²: Countdown und Tage seit, Tage ohne, Wartung, Sprüche, heute und morgen, was gerade läuft, heute vor … Jahren, Luftqualität, Erdbeben, Regenradar und Verkehr.',
  },
  author: 'Kiosko',
  license: 'MIT',
  icon: 'layout-grid',
  // Measured with `kiosko plugins check --resources`: 88 MB settled with all eleven cards, 110 MB at
  // the peak. Rounded up: the maps keep their last picture each, and real lists can be longer.
  resources: {
    memoryMb: 120,
    cpu: 'low',
    note: {
      en: 'Each rain or traffic map keeps its last picture (660×400) and its map tiles on disk; the other cards keep only their last answer.',
      es: 'Cada mapa de lluvia o de tráfico guarda su última imagen (660×400) y sus teselas en disco; las demás tarjetas, solo su última respuesta.',
      'zh-Hant': '每張降雨或交通地圖保留最後一張圖片（660×400），地圖圖塊存放在磁碟上；其他卡片只保留最後一次的回應。',
      'zh-Hans': '每张降雨或路况地图保留最后一张图片（660×400），地图瓦片存放在磁盘上；其他卡片只保留最后一次的响应。',
      de: 'Jede Regen- oder Verkehrskarte behält ihr letztes Bild (660×400) und ihre Kartenkacheln auf der Festplatte; die anderen Karten nur ihre letzte Antwort.',
    },
  },
  widgets: [countdown, dayswithout, upkeep, compliments, tasks, nowplaying, onthisday, airquality, earthquakes, rainmap, trafficmap],
  sources: [marksSource],
});
