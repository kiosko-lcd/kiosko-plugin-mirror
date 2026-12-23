/**
 * What's playing. A port of MMM-NowPlayingOnSpotify without Spotify's API: it
 * asks any Linux player over D-Bus (MPRIS, with `gdbus`, which GNOME already
 * ships), be it Spotify, the browser or VLC. Cover, title, artist and a
 * progress bar. Only takes its turn while something plays.
 */
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { defineWidget, localize, t, type Graphics, type Image, type Theme } from '@kiosko/sdk';
import { Mpris, gdbusWatch } from './mpris.ts';
import { clamp, within } from './util.ts';

const execFileAsync = promisify(execFile);

export interface Playing {
  player: string;
  status: 'Playing' | 'Paused' | 'Stopped';
  title: string;
  artists: string[];
  album: string;
  artUrl: string;
  /** Length and position when they were read, in ms. */
  lengthMs: number;
  positionMs: number;
  at: number;
}

export interface NowPlayingData extends Playing {
  /** The decoded cover, if it could be read. */
  art?: Image;
}

/** Text value of a key in `gdbus` output (GVariant as text). */
function gstr(out: string, key: string): string {
  const m = new RegExp(`'${key.replace(/[:]/g, '\\$&')}': <(?:'((?:[^'\\\\]|\\\\.)*)'|"((?:[^"\\\\]|\\\\.)*)")>`).exec(out);
  return (m?.[1] ?? m?.[2] ?? '').replace(/\\(.)/g, '$1');
}

function gnum(out: string, key: string): number {
  const m = new RegExp(`'${key}': <(?:u?int64 |uint32 |int32 )?(-?\\d+)>`).exec(out);
  return m ? Number(m[1]) : 0;
}

/** What matters of `Properties.GetAll org.mpris.MediaPlayer2.Player`. */
export function parsePlayer(out: string, player: string, at: number): Playing {
  const artists = /'xesam:artist': <\[([^\]]*)\]>/.exec(out)?.[1] ?? '';
  const status = gstr(out, 'PlaybackStatus');
  return {
    player,
    status: status === 'Playing' || status === 'Paused' ? status : 'Stopped',
    title: gstr(out, 'xesam:title'),
    artists: [...artists.matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)].map((m) => (m[1] ?? m[2] ?? '').replace(/\\(.)/g, '$1')),
    album: gstr(out, 'xesam:album'),
    artUrl: gstr(out, 'mpris:artUrl'),
    lengthMs: Math.round(gnum(out, 'mpris:length') / 1000),
    positionMs: Math.round(gnum(out, 'Position') / 1000),
    at,
  };
}

/** The one to show: playing before paused, the preferred player first. */
export function choosePlayer(found: Playing[], prefer: string): Playing | null {
  const p = prefer.trim().toLowerCase();
  const ordered = p ? [...found.filter((x) => x.player.toLowerCase().includes(p)), ...found.filter((x) => !x.player.toLowerCase().includes(p))] : found;
  return ordered.find((x) => x.status === 'Playing' && x.title) ?? ordered.find((x) => x.status === 'Paused' && x.title) ?? null;
}

/** Elapsed time now, extrapolated from the last reading while playing. */
export function positionAt(p: Playing, now: number): number {
  return Math.min(p.lengthMs, p.positionMs + (p.status === 'Playing' ? Math.max(0, now - p.at) : 0));
}

const mmss = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

const gdbus = async (args: string[], signal: AbortSignal) => (await execFileAsync('gdbus', ['call', '--session', ...args], { timeout: 3000, signal })).stdout;

/** The session's players, shared by every widget: asked again only when a monitor says something changed. */
let players: Mpris | null = null;
/** For the tests: other `gdbus` calls and monitors (`null`: the real ones, made on first use). */
export function usePlayers(p: Mpris | null): void {
  players?.stop();
  players = p;
}

/** Covers already decoded, by URL: they change with the song, not on every poll. */
const covers = new Map<string, Image | null>();

async function readCover(url: string, load: (src: Buffer) => Promise<Image>, signal: AbortSignal): Promise<Image | undefined> {
  if (!url) return undefined;
  if (covers.has(url)) return covers.get(url) ?? undefined;
  let img: Image | null = null;
  try {
    let buf: Buffer | null = null;
    if (url.startsWith('file://')) buf = await readFile(fileURLToPath(url));
    else if (/^https?:\/\//.test(url)) {
      const res = await fetch(url, { signal: within(signal, 8000) });
      if (res.ok) buf = Buffer.from(await res.arrayBuffer());
    }
    if (buf) img = await load(buf);
  } catch {
    // No cover.
  }
  if (covers.size > 20) covers.clear();
  covers.set(url, img);
  return img ?? undefined;
}

/** A stand-in cover: a gradient square with a note, so the layout doesn't jump. */
function drawPlaceholder(g: Graphics, x: number, y: number, side: number, theme: Theme): void {
  const grad = g.createLinearGradient(x, y, x + side, y + side);
  grad.addColorStop(0, theme.colors.accent);
  grad.addColorStop(1, theme.colors.surfaceEdge);
  g.fillStyle = grad;
  g.beginPath();
  g.roundRect(x, y, side, side, Math.min(12, side / 10));
  g.fill();
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.font = `${Math.round(side * 0.5)}px "${theme.fonts.sansBold}"`;
  g.textAlign = 'center';
  g.fillText('♪', x + side / 2, y + side * 0.68);
  g.textAlign = 'left';
}

export const nowplaying = defineWidget({
  id: 'nowplaying',
  name: { en: 'Now playing', es: 'Sonando', 'zh-Hant': '正在播放', 'zh-Hans': '正在播放', de: 'Läuft gerade' },
  description: {
    en: 'The song playing on this computer (any MPRIS player on Linux: Spotify, browser, VLC…), with cover and progress. Hidden while nothing plays.',
    es: 'La canción que suena en este ordenador (cualquier reproductor MPRIS de Linux: Spotify, navegador, VLC…), con portada y avance. Se oculta si no suena nada.',
    'zh-Hant': '這台電腦正在播放的歌曲（Linux 上任何 MPRIS 播放器：Spotify、瀏覽器、VLC…），附封面與進度。沒有播放時會隱藏。',
    'zh-Hans': '这台电脑正在播放的歌曲（Linux 上任何 MPRIS 播放器：Spotify、浏览器、VLC…），附封面和进度。没有播放时会隐藏。',
    de: 'Der Song, der auf diesem Computer läuft (jeder MPRIS-Player unter Linux: Spotify, Browser, VLC…), mit Cover und Fortschritt. Ausgeblendet, solange nichts läuft.',
  },
  icon: 'music',
  category: 'media',
  tags: ['magicmirror', 'spotify', 'mpris'],
  size: { min: { w: 280, h: 100 }, preferred: { w: 600, h: 220 } },
  options: t.object({
    showPaused: t.boolean({ label: { en: 'Also while paused', es: 'También en pausa', 'zh-Hant': '暫停時也顯示', 'zh-Hans': '暂停时也显示', de: 'Auch pausiert' } }),
    prefer: t.string({ placeholder: 'spotify', label: { en: 'Preferred player', es: 'Reproductor preferido', 'zh-Hant': '偏好的播放器', 'zh-Hans': '首选播放器', de: 'Bevorzugter Player' }, help: { en: 'Part of its MPRIS name; empty = whichever plays.', es: 'Parte de su nombre MPRIS; vacío = el que suene.', 'zh-Hant': '其 MPRIS 名稱的一部分；留空 = 任何正在播放的。', 'zh-Hans': '其 MPRIS 名称的一部分；留空 = 任何正在播放的。', de: 'Teil seines MPRIS-Namens; leer = der, der gerade spielt.' } }),
    showCover: t.boolean({ default: true, label: { en: 'Show the cover', es: 'Mostrar la portada', 'zh-Hant': '顯示封面', 'zh-Hans': '显示封面', de: 'Cover zeigen' } }),
  }),
  // Progress is extrapolated in render; what takes a poll to show is a new
  // song or player. A poll asks the players only if a monitor saw a change (mpris.ts).
  intervalMs: 30_000,
  redraw: { everyMs: 5000 },
  async fetch({ options, canvas, signal }): Promise<NowPlayingData | null> {
    players ??= new Mpris({ call: gdbus, watch: gdbusWatch });
    const found = await players.read(signal);
    const best = choosePlayer(found, options.prefer);
    if (!best) return null;
    const art = options.showCover ? await readCover(best.artUrl, (b) => canvas.loadImage(b), signal) : undefined;
    return art ? { ...best, art } : best;
  },
  visible: ({ options, data }) => Boolean(data && (data.status === 'Playing' || (options.showPaused && data.status === 'Paused'))),
  render(g, { data, now, box: tile, theme, kit, options }) {
    if (!data) return;
    // A column: cover, text and bar kept together in the middle, not spread along it.
    const blockH = Math.min(tile.h, tile.w * 1.9);
    const box = { ...tile, y: tile.y + (tile.h - blockH) / 2, h: blockH };
    const { colors, fonts } = theme;
    // Tall tiles: cover on top, text below. Otherwise cover on the left.
    const tall = box.h >= box.w * 0.85;
    let x = box.x, w = box.w, top = box.y;
    if (options.showCover) {
      const side = tall ? Math.min(box.w, box.h * 0.5) : Math.min(box.h, Math.max(300, box.h * 0.8), box.w * 0.4);
      if (side >= 48) {
        const ax = tall ? box.x + (box.w - side) / 2 : box.x, ay = tall ? box.y : box.y + (box.h - side) / 2;
        if (data.art) g.drawImage(data.art, ax, ay, side, side);
        else drawPlaceholder(g, ax, ay, side, theme);
        if (tall) top = box.y + side + Math.round(side * 0.08);
        else {
          x += side + Math.round(side * 0.1);
          w = box.x + box.w - x;
        }
      }
    }
    const h = box.y + box.h - top;
    const hasBar = data.lengthMs > 0;
    const barBlock = hasBar ? clamp(h * 0.22, 26, 56) : 0;
    const titleSize = Math.round(clamp(Math.min(h * (tall ? 0.24 : 0.2), w / 7), 14, 90));
    const whoSize = Math.round(titleSize * 0.7);
    // Two lines of title when there is room, one otherwise.
    const twoLines = h - barBlock >= titleSize * 2.3 + whoSize * 1.4;
    const titleLines = kit.wrapLines(g, data.title, w, twoLines ? 2 : 1, { size: titleSize, family: fonts.sans });
    // Centred under a centred cover; left-aligned next to it.
    const align = tall ? ('center' as const) : ('left' as const);
    const tx = tall ? box.x + box.w / 2 : x;
    let y = top + titleSize * 0.95;
    for (const l of titleLines) {
      kit.drawTracked(g, l, tx, y, { size: titleSize, family: fonts.sans, color: colors.ink, align });
      y += titleSize * 1.13;
    }
    const who = [data.artists.join(', '), data.album].filter(Boolean).join(' · ');
    if (who && y + whoSize * 0.1 <= box.y + box.h - barBlock) {
      // Smaller before cut.
      const least = Math.min(whoSize, Math.max(12, Math.round(whoSize * 0.65)));
      const size = kit.measureTracked(g, who, { size: least, family: fonts.sans }) <= w ? kit.fitSize(g, who, w, { size: whoSize, family: fonts.sans }, least) : whoSize;
      kit.drawTracked(g, kit.truncate(g, who, w, { size, family: fonts.sans }), tx, y + whoSize * 0.1, { size, family: fonts.sans, color: colors.inkDim, align });
    }
    if (hasBar) {
      const pos = positionAt(data, now);
      const bh = Math.max(4, Math.round(barBlock * 0.14));
      const label = `${mmss(pos)} / ${mmss(data.lengthMs)} · ${data.player}`;
      const meta = kit.fitSize(g, label, w, { size: Math.round(clamp(barBlock * 0.4, 11, 22)), family: fonts.mono }, 10);
      const by = box.y + box.h - meta * 1.5 - bh;
      g.fillStyle = colors.surfaceEdge;
      g.beginPath();
      g.roundRect(x, by, w, bh, bh / 2);
      g.fill();
      g.fillStyle = data.status === 'Playing' ? colors.info : colors.inkDim;
      g.beginPath();
      g.roundRect(x, by, Math.max(bh, (w * pos) / data.lengthMs), bh, bh / 2);
      g.fill();
      kit.drawTracked(g, kit.truncate(g, label, w, { size: meta, family: fonts.mono }), tx, box.y + box.h - meta * 0.25, { size: meta, family: fonts.mono, color: colors.inkDim, align });
    }
  },
  // A made-up song, named in the user's language.
  demo: ({ now, locale }) => ({
    data: {
      player: 'spotify',
      status: 'Playing',
      title: localize({ en: 'Midnight Drive', es: 'Carretera de medianoche', de: 'Mitternachtsfahrt', 'zh-Hant': '午夜兜風', 'zh-Hans': '午夜兜风' }, locale),
      artists: [localize({ en: 'The Example Band', es: 'La Banda de Ejemplo', de: 'Die Beispielband', 'zh-Hant': '範例樂團', 'zh-Hans': '示例乐队' }, locale)],
      album: localize({ en: 'Neon Roads', es: 'Calles de neón', de: 'Neonstraßen', 'zh-Hant': '霓虹街道', 'zh-Hans': '霓虹街道' }, locale),
      artUrl: '',
      lengthMs: 214_000,
      positionMs: 83_000,
      at: now,
    } satisfies NowPlayingData,
  }),
});
