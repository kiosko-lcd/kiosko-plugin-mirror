import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Call, type Monitor, Mpris, type Watch } from './mpris.ts';
import { nowplaying, usePlayers } from './nowplaying.ts';

const SPOTIFY = `({'PlaybackStatus': <'Playing'>, 'Metadata': <{'xesam:title': <'Song A'>, 'xesam:artist': <['Band']>, 'mpris:length': <int64 200000000>}>, 'Position': <int64 1000000>},)`;
const PAUSED = SPOTIFY.replace("'Playing'", "'Paused'");

/** A session bus made up: its players, the `gdbus call`s and the monitors started. */
function fakeBus() {
  const state = { names: [] as string[], props: new Map<string, string>() };
  const calls: string[][] = [];
  const monitors: { dest: string; path?: string; lines: ((l: string) => void)[]; exits: (() => void)[]; stopped: boolean }[] = [];
  const call: Call = async (args) => {
    calls.push(args);
    const dest = args[args.indexOf('--dest') + 1]!;
    if (dest === 'org.freedesktop.DBus') return `([${state.names.map((n) => `'${n}'`).join(', ')}, ':1.5'],)`;
    const p = state.props.get(dest);
    if (!p) throw new Error('no reply');
    return p;
  };
  const watch: Watch = (dest, path) => {
    const m = { dest, path, lines: [] as ((l: string) => void)[], exits: [] as (() => void)[], stopped: false };
    monitors.push(m);
    const mon: Monitor = { onLine: (cb) => void m.lines.push(cb), onExit: (cb) => void m.exits.push(cb), stop: () => void (m.stopped = true) };
    return mon;
  };
  const say = (dest: string, line: string) => { for (const m of monitors) if (m.dest === dest && !m.stopped) for (const cb of m.lines) cb(line); };
  const live = () => monitors.filter((m) => !m.stopped);
  return { state, calls, monitors, call, watch, say, live };
}

const signal = new AbortController().signal;

test('mpris: polls every 30 s with nothing playing spawn nothing after the first read', async () => {
  const bus = fakeBus();
  let t = 0;
  const m = new Mpris({ call: bus.call, watch: bus.watch, now: () => t });
  assert.deepEqual(await m.read(signal), []);
  assert.equal(bus.calls.length, 1, 'one ListNames');
  assert.equal(bus.monitors.length, 1, 'one monitor, on the bus');
  // Ten minutes of 30 s polls: nothing spoke, nothing is asked.
  for (let i = 1; i < 20; i++) {
    t = i * 30_000;
    assert.deepEqual(await m.read(signal), []);
  }
  assert.equal(bus.calls.length, 1);
  assert.equal(bus.monitors.length, 1);
  // Past refreshMs it asks again anyway, in case a signal was missed.
  t = 10 * 60_000;
  await m.read(signal);
  assert.equal(bus.calls.length, 2);
  m.stop();
});

test('mpris: a player that appears, changes song, pauses and goes is read only when it happens', async () => {
  const bus = fakeBus();
  let t = 0;
  const m = new Mpris({ call: bus.call, watch: bus.watch, now: () => t });
  await m.read(signal);
  const n0 = bus.calls.length;
  // Spotify starts: the bus monitor sees its name.
  bus.state.names = ['org.mpris.MediaPlayer2.spotify'];
  bus.state.props.set('org.mpris.MediaPlayer2.spotify', SPOTIFY);
  bus.say('org.freedesktop.DBus', "/org/freedesktop/DBus: org.freedesktop.DBus.NameOwnerChanged ('org.mpris.MediaPlayer2.spotify', '', ':1.9')");
  t = 30_000;
  const [p] = await m.read(signal);
  assert.equal(p?.title, 'Song A');
  assert.equal(p?.status, 'Playing');
  assert.equal(bus.calls.length - n0, 2, 'ListNames and its GetAll');
  const spotify = bus.monitors.find((x) => x.dest === 'org.mpris.MediaPlayer2.spotify');
  assert.ok(spotify, 'a monitor on the player');
  // Its monitor's first line (it found the name) asks once more, for what it may have missed starting.
  bus.say('org.mpris.MediaPlayer2.spotify', 'The name org.mpris.MediaPlayer2.spotify is owned by :1.9');
  t = 60_000;
  await m.read(signal);
  const n1 = bus.calls.length;
  // Quiet: the reading is reused, with the time it was read (the widget extrapolates the position).
  t = 90_000;
  const [same] = await m.read(signal);
  assert.equal(bus.calls.length, n1);
  assert.equal(same?.at, 60_000);
  // Paused: PropertiesChanged.
  bus.state.props.set('org.mpris.MediaPlayer2.spotify', PAUSED);
  bus.say('org.mpris.MediaPlayer2.spotify', "/org/mpris/MediaPlayer2: org.freedesktop.DBus.Properties.PropertiesChanged ('org.mpris.MediaPlayer2.Player', {'PlaybackStatus': <'Paused'>}, @as [])");
  t = 120_000;
  assert.equal((await m.read(signal))[0]?.status, 'Paused');
  assert.equal(bus.calls.length - n1, 2);
  // Gone: its monitor stops with it.
  bus.state.names = [];
  bus.say('org.freedesktop.DBus', "/org/freedesktop/DBus: org.freedesktop.DBus.NameOwnerChanged ('org.mpris.MediaPlayer2.spotify', ':1.9', '')");
  t = 150_000;
  assert.deepEqual(await m.read(signal), []);
  assert.ok(spotify.stopped);
  // Other names coming and going on the bus are not players.
  const n2 = bus.calls.length;
  bus.say('org.freedesktop.DBus', "/org/freedesktop/DBus: org.freedesktop.DBus.NameOwnerChanged (':1.77', '', ':1.77')");
  t = 180_000;
  await m.read(signal);
  assert.equal(bus.calls.length, n2);
  m.stop();
});

test('mpris: nobody reading (screens paused) stops the monitors; the next read starts them again', async () => {
  const bus = fakeBus();
  bus.state.names = ['org.mpris.MediaPlayer2.vlc'];
  bus.state.props.set('org.mpris.MediaPlayer2.vlc', SPOTIFY);
  let t = 0;
  const m = new Mpris({ call: bus.call, watch: bus.watch, now: () => t, idleMs: 20 });
  await m.read(signal);
  assert.equal(m.monitors, 2);
  t = 1000;
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(m.monitors, 0);
  assert.equal(bus.live().length, 0, 'every gdbus monitor stopped');
  const n = bus.calls.length;
  await m.read(signal);
  assert.equal(m.monitors, 2);
  assert.equal(bus.calls.length - n, 2, 'read again from scratch');
  m.stop();
});

test('mpris: without monitors (gdbus monitor failing) every read asks, as before', async () => {
  const bus = fakeBus();
  bus.state.names = ['org.mpris.MediaPlayer2.spotify'];
  bus.state.props.set('org.mpris.MediaPlayer2.spotify', SPOTIFY);
  let t = 0;
  let started = 0;
  const m = new Mpris({ call: bus.call, watch: () => { started++; throw new Error('ENOENT'); }, now: () => t });
  for (let i = 0; i < 4; i++) {
    t = i * 30_000;
    assert.equal((await m.read(signal))[0]?.title, 'Song A');
  }
  assert.equal(bus.calls.length, 8, 'ListNames and GetAll on each read');
  assert.equal(started, 1, 'not retried before retryMs');
  // A bus monitor that ends: every read asks until it is started again.
  const bus2 = fakeBus();
  const m2 = new Mpris({ call: bus2.call, watch: bus2.watch, now: () => t });
  await m2.read(signal);
  for (const cb of bus2.monitors[0]!.exits) cb();
  const n = bus2.calls.length;
  await m2.read(signal);
  await m2.read(signal);
  assert.equal(bus2.calls.length - n, 2);
  m.stop();
  m2.stop();
});

test('nowplaying: two widgets polling every 30 s for five minutes start gdbus four times, not forty', async () => {
  const bus = fakeBus();
  bus.state.names = ['org.mpris.MediaPlayer2.spotify'];
  bus.state.props.set('org.mpris.MediaPlayer2.spotify', SPOTIFY);
  let t = 0;
  usePlayers(new Mpris({ call: bus.call, watch: bus.watch, now: () => t }));
  const canvas = { loadImage: async () => { throw new Error('no cover'); } };
  const ctx = (prefer: string) => ({ options: { prefer, showCover: false, showPaused: false }, canvas, signal }) as unknown as Parameters<NonNullable<typeof nowplaying.fetch>>[0];
  let shown = '';
  for (let i = 0; i < 10; i++) {
    t = i * 30_000;
    const a = await nowplaying.fetch!(ctx(''));
    const b = await nowplaying.fetch!(ctx('spotify'));
    shown = `${a?.title}|${b?.title}`;
  }
  assert.equal(shown, 'Song A|Song A');
  // Spawned: ListNames and GetAll once, and two monitors (the bus, the player). Polling as before: 2 × 10 × 2 = 40.
  assert.equal(bus.calls.length, 2);
  assert.equal(bus.monitors.length, 2);
  usePlayers(null);
});
