/**
 * The MPRIS players of the session bus, read only when something changed.
 *
 * Asking every player on every poll (`gdbus call` for the list and one per
 * player, every 30 s and widget) started a program a dozen times a minute on
 * Kiosko's main thread, each blocking it some 30 ms, and almost always to
 * learn that nothing changed. Instead, long-lived `gdbus monitor`s say when
 * something does: one on the bus itself (a player comes or goes:
 * NameOwnerChanged of an `org.mpris.MediaPlayer2.*` name) and one per player
 * (PropertiesChanged: another song, play, pause; Seeked). Until one of them
 * speaks, a read gives back the players as last read; the position is
 * extrapolated from that reading, as the widget always did between polls.
 *
 * When no widget reads for a while (its screen paused, its page not shown)
 * the monitors are stopped. If they can't be started, or end, every read
 * asks the players again, as before.
 */
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
// Circular, but only called at read time: both modules are loaded by then.
import { type Playing, parsePlayer } from './nowplaying.ts';

/** `gdbus call --session <args>`: its standard output. */
export type Call = (args: string[], signal: AbortSignal) => Promise<string>;

/** A long-lived `gdbus monitor --session --dest <dest>`: each line it prints, and its end. */
export interface Monitor {
  onLine(cb: (line: string) => void): void;
  onExit(cb: () => void): void;
  stop(): void;
}
export type Watch = (dest: string, objectPath?: string) => Monitor;

const PREFIX = 'org.mpris.MediaPlayer2.';

export interface MprisOptions {
  call: Call;
  watch: Watch;
  now?: () => number;
  /** Read again after this long even if nobody spoke (a signal missed). */
  refreshMs?: number;
  /** Stop the monitors when nobody read for this long. */
  idleMs?: number;
  /** After the bus monitor ends, wait this long before starting another (meanwhile, every read asks). */
  retryMs?: number;
}

export class Mpris {
  private readonly call: Call;
  private readonly watch: Watch;
  private readonly now: () => number;
  private readonly refreshMs: number;
  private readonly idleMs: number;
  private readonly retryMs: number;
  private bus: Monitor | null = null;
  private busEndedAt = -Infinity;
  private readonly players = new Map<string, Monitor>();
  private dirty = true;
  private cache: Playing[] | null = null;
  private readAt = 0;
  private lastUse = 0;
  private inflight: Promise<Playing[]> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(o: MprisOptions) {
    this.call = o.call;
    this.watch = o.watch;
    this.now = o.now ?? Date.now;
    this.refreshMs = o.refreshMs ?? 10 * 60_000;
    this.idleMs = o.idleMs ?? 2 * 60_000;
    this.retryMs = o.retryMs ?? 5 * 60_000;
  }

  /** The players, each as `parsePlayer` reads it. */
  read(signal: AbortSignal): Promise<Playing[]> {
    this.lastUse = this.now();
    this.armIdle();
    this.startBus();
    const fresh = !this.dirty && this.cache && this.bus && this.now() - this.readAt < this.refreshMs;
    if (fresh) return Promise.resolve(this.cache!);
    this.inflight ??= this.readAll(signal).finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  /** Monitors running (for the tests). */
  get monitors(): number {
    return (this.bus ? 1 : 0) + this.players.size;
  }

  /** Stops every monitor; the next read starts them again. */
  stop(): void {
    this.bus?.stop();
    this.bus = null;
    for (const m of this.players.values()) m.stop();
    this.players.clear();
    this.cache = null;
    this.dirty = true;
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  private armIdle(): void {
    if (this.idleTimer) return;
    const check = () => {
      this.idleTimer = null;
      const left = this.lastUse + this.idleMs - this.now();
      if (left <= 0) return this.stop();
      this.idleTimer = setTimeout(check, left);
      this.idleTimer.unref?.();
    };
    this.idleTimer = setTimeout(check, this.idleMs);
    this.idleTimer.unref?.();
  }

  private startBus(): void {
    if (this.bus || this.now() - this.busEndedAt < this.retryMs) return;
    let m: Monitor;
    try {
      m = this.watch('org.freedesktop.DBus');
    } catch {
      this.busEndedAt = this.now();
      return;
    }
    this.bus = m;
    // A new monitor may have missed what happened before it: read again.
    this.dirty = true;
    m.onLine((line) => {
      if (line.includes('NameOwnerChanged') && line.includes(PREFIX)) this.dirty = true;
    });
    m.onExit(() => {
      if (this.bus !== m) return;
      this.bus = null;
      this.busEndedAt = this.now();
      this.dirty = true;
    });
  }

  private watchPlayer(name: string): void {
    if (this.players.has(name)) return;
    let m: Monitor;
    try {
      m = this.watch(name, '/org/mpris/MediaPlayer2');
    } catch {
      // Not watched: this player is asked on every read.
      this.dirty = true;
      return;
    }
    this.players.set(name, m);
    // Anything it says (its first line included): read again.
    m.onLine(() => {
      this.dirty = true;
    });
    m.onExit(() => {
      if (this.players.get(name) !== m) return;
      this.players.delete(name);
      this.dirty = true;
    });
  }

  private async readAll(signal: AbortSignal): Promise<Playing[]> {
    // Before reading: what changes while we read marks it again.
    this.dirty = false;
    const at = this.now();
    let names: string[];
    try {
      const list = await this.call(['--dest', 'org.freedesktop.DBus', '--object-path', '/org/freedesktop/DBus', '--method', 'org.freedesktop.DBus.ListNames'], signal);
      names = [...list.matchAll(/'(org\.mpris\.MediaPlayer2\.[^']+)'/g)].map((m) => m[1]!);
    } catch (err) {
      this.dirty = true;
      throw err;
    }
    if (this.bus) {
      for (const [name, m] of this.players) {
        if (names.includes(name)) continue;
        m.stop();
        this.players.delete(name);
      }
      for (const name of names) this.watchPlayer(name);
    }
    const found: Playing[] = [];
    for (const name of names) {
      try {
        const out = await this.call(['--dest', name, '--object-path', '/org/mpris/MediaPlayer2', '--method', 'org.freedesktop.DBus.Properties.GetAll', 'org.mpris.MediaPlayer2.Player'], signal);
        found.push(parsePlayer(out, name.slice(PREFIX.length).split('.')[0]!, at));
      } catch {
        // A player that doesn't answer doesn't hide the others; ask it again next time.
        this.dirty = true;
      }
    }
    this.cache = found;
    this.readAt = at;
    return found;
  }
}

/** The monitors running, stopped when Kiosko exits (a quiet one would only notice at its next signal). */
const live = new Set<{ kill: () => void }>();
let hooked = false;

/** The real `Watch`: `gdbus monitor --session --dest <dest> [--object-path <path>]`. */
export const gdbusWatch: Watch = (dest, objectPath) => {
  if (!hooked) {
    hooked = true;
    process.once('exit', () => {
      for (const c of live) c.kill();
    });
  }
  const child = spawn('gdbus', ['monitor', '--session', '--dest', dest, ...(objectPath ? ['--object-path', objectPath] : [])], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  // It must not keep Kiosko from exiting.
  child.unref();
  const lines = createInterface({ input: child.stdout! });
  (child.stdout as { unref?: () => void } | null)?.unref?.();
  const exits: (() => void)[] = [];
  let ended = false;
  const handle = { kill: () => child.kill() };
  live.add(handle);
  const end = () => {
    if (ended) return;
    ended = true;
    live.delete(handle);
    for (const cb of exits) cb();
  };
  child.once('error', end);
  child.once('exit', end);
  return {
    onLine: (cb) => void lines.on('line', cb),
    onExit: (cb) => void exits.push(cb),
    stop: () => {
      live.delete(handle);
      lines.close();
      child.kill();
    },
  };
};
