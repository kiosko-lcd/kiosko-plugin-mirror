/**
 * What the counters and the upkeep list remember: when each "days without"
 * counter was last reset (and its record), and when each chore was last
 * done. One small JSON file in the plugin's data folder (`marks.json`), so
 * a tap on the tablet in the hall shows on the panel in the office, and it
 * all survives a restart. A tap writes it (read, change, write to a
 * temporary file, rename); the `mirror/marks` source watches the folder and
 * gives it to every widget at once. Nothing is polled and nothing ticks:
 * the days are worked out from these dates and the clock at each paint.
 */
import { mkdirSync, readFileSync, renameSync, watch, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineSource, t } from '@kiosko/sdk';

export const FILE = 'marks.json';
export const MARKS = 'mirror/marks';

/** A "days without" counter. */
export interface Streak {
  /** When it started counting (epoch ms): the last reset, or the first tap. */
  start: number;
  /** The longest run it had before this one, in days. */
  best: number;
  /** When that run ended. */
  bestEnd?: number;
  /** Times it was reset. */
  resets: number;
  /** When this entry was written. */
  at: number;
}

/** A chore of the upkeep list. */
export interface Chore {
  /** When it was last marked done (epoch ms). */
  done: number;
  at: number;
}

export interface Marks {
  v: 1;
  streaks: Record<string, Streak>;
  chores: Record<string, Chore>;
}

export type Kind = 'streaks' | 'chores';
type EntryOf<K extends Kind> = Marks[K][string];

export const EMPTY: Marks = { v: 1, streaks: {}, chores: {} };

/** Entries kept of each kind: the ones written longest ago go first (renamed counters leave old ones behind). */
export const MAX_ENTRIES = 60;

/** The key of a counter or a chore: the same words (any case, any spacing) on any screen are the same one. */
export const keyOf = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');

export function readMarks(dir: string): Marks {
  if (!dir) return EMPTY;
  try {
    const j = JSON.parse(readFileSync(join(dir, FILE), 'utf8')) as Partial<Marks>;
    if (!j || j.v !== 1) return EMPTY;
    const obj = (x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, never>) : {});
    return { v: 1, streaks: obj(j.streaks), chores: obj(j.chores) };
  } catch {
    return EMPTY;
  }
}

/**
 * Changes one entry: `change` gets it (undefined when there is none) and
 * returns the new one (undefined: removed; the same object: left alone,
 * nothing written). Written whole, atomically; `at` is set to `now`.
 * Returns the marks as they are now.
 */
export function writeMark<K extends Kind>(dir: string, kind: K, key: string, now: number, change: (e: EntryOf<K> | undefined) => Omit<EntryOf<K>, 'at'> | EntryOf<K> | undefined): Marks {
  // No folder (a check that gives none): nothing kept, never in the working directory.
  if (!dir) return EMPTY;
  const all = readMarks(dir);
  const entries = { ...all[kind] } as Record<string, EntryOf<K>>;
  const current = entries[key];
  const next = change(current);
  if (next === current) return all;
  if (next) entries[key] = { ...next, at: now } as EntryOf<K>;
  else delete entries[key];
  const keys = Object.keys(entries).sort((a, b) => entries[b]!.at - entries[a]!.at);
  for (const k of keys.slice(MAX_ENTRIES)) delete entries[k];
  const out: Marks = { ...all, [kind]: entries };
  mkdirSync(dir, { recursive: true });
  const file = join(dir, FILE);
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  writeFileSync(tmp, JSON.stringify(out));
  renameSync(tmp, file);
  for (const poke of readers.get(dir) ?? []) poke();
  return out;
}

/** Who reads each folder's file in this process (the source's watch): told after each write, so a tap shows even where file watching fails. */
const readers = new Map<string, Set<() => void>>();

function onWrite(dir: string, poke: () => void): () => void {
  let set = readers.get(dir);
  if (!set) readers.set(dir, (set = new Set()));
  set.add(poke);
  return () => {
    set.delete(poke);
    if (!set.size) readers.delete(dir);
  };
}

/** Reads the folder's file now and whenever it changes; returns how to stop. */
export function watchMarks(dir: string, emit: (m: Marks) => void, log: (m: string) => void = () => undefined, watchDir: typeof watch = watch): () => void {
  try {
    mkdirSync(dir, { recursive: true });
  } catch {
    /* readMarks says EMPTY */
  }
  emit(readMarks(dir));
  let pending: ReturnType<typeof setTimeout> | undefined;
  let w: ReturnType<typeof watch> | undefined;
  // A write and its rename come together (and a tap here is told twice: by the watch and by the write): read once, a moment after.
  const soon = () => {
    clearTimeout(pending);
    pending = setTimeout(() => emit(readMarks(dir)), 25);
  };
  // The taps of this process, even where watching fails (no inotify left, a network folder).
  const unpoke = onWrite(dir, soon);
  try {
    // The folder, not the file: a tap replaces the file (a rename), which a watch on the file would lose.
    w = watchDir(dir, { persistent: false }, (_ev, file) => {
      if (file && file !== FILE) return;
      soon();
    });
    w.on('error', (err) => log(`watch: ${err.message}`));
  } catch (err) {
    log(`watch: ${(err as Error).message}`);
  }
  return () => {
    clearTimeout(pending);
    unpoke();
    w?.close();
  };
}

export const marksSource = defineSource({
  id: 'marks',
  name: { en: 'Resets and chores done', es: 'Reinicios y tareas hechas', de: 'Neustarts und erledigte Aufgaben', 'zh-Hans': '重置与已完成的保养', 'zh-Hant': '重置與已完成的保養' },
  description: {
    en: 'When each “days without” counter was reset, its record, and when each upkeep chore was last done, kept in the plugin’s data folder: the same on every screen, read again when a tap changes it.',
    es: 'Cuándo se reinició cada contador de «días sin», su récord y cuándo se hizo por última vez cada tarea de mantenimiento, guardado en la carpeta de datos del plugin: lo mismo en todas las pantallas, leído de nuevo cuando un toque lo cambia.',
    de: 'Wann jeder „Tage ohne“-Zähler zurückgesetzt wurde, sein Rekord und wann jede Wartungsaufgabe zuletzt erledigt wurde, im Datenordner des Plugins: auf allen Bildschirmen gleich, neu gelesen, wenn ein Tippen es ändert.',
    'zh-Hans': '每个“无……天数”计数器的重置时间与纪录，以及每项定期保养上次完成的时间，保存在插件的数据文件夹中：所有屏幕共用，轻触改变后立即重新读取。',
    'zh-Hant': '每個「無……天數」計數器的重置時間與紀錄，以及每項定期保養上次完成的時間，保存在外掛的資料夾中：所有螢幕共用，輕觸改變後立即重新讀取。',
  },
  options: t.object({}),
  watch: (ctx, emit) => watchMarks(ctx.dataDir, emit, ctx.log),
  demo: () => EMPTY,
});

export const marksOf = (sources: Record<string, unknown> | undefined): Marks => (sources?.[MARKS] as Marks | undefined) ?? EMPTY;
