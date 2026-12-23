# kiosko-plugin-mirror

MagicMirror²-style cards: countdown and days since, days without, upkeep, compliments, today and tomorrow, now playing, on this day, air quality, earthquakes, rain radar and traffic.

A plugin for [Kiosko](https://github.com/kiosko-lcd/kiosko), the widget mosaic for small USB LCD panels.

![Countdown](docs/countdown.png)

## Install

In Kiosko, **Plugins → Install from npm** → `kiosko-plugin-mirror`, then restart Kiosko. Or from a terminal:

```sh
npm install --prefix ~/.config/kiosko/plugins kiosko-plugin-mirror
```

(macOS: `~/Library/Application Support/Kiosko/plugins`, Windows: `%APPDATA%\Kiosko\plugins`.)

## Requirements

- Location in Kiosko → Settings for air quality, earthquakes and the rain radar. *Now playing* reads MPRIS (Linux).

## What it does on your machine

- **Internet**: contacts `air-quality-api.open-meteo.com`, `www.seismicportal.eu`, `api.rainviewer.com`, `tile.openstreetmap.org`, `nominatim.openstreetmap.org`, `*.wikipedia.org`, `api.tomtom.com`.
- **Runs**: `gdbus`, `glab`.
- **Devices**: mpris.

## Widgets

### Countdown — `mirror/countdown`

Days left until your important dates, nearest first, and the days since the ones that still count once they pass. Birthdays and anniversaries come back every year.

![Countdown](docs/countdown.png)

| Option | Type | Default | |
|---|---|---|---|
| `events` | list | `[]` | Dates. Past dates hide themselves, unless they count the days since; yearly ones come back. |
| `rows` | number | `4` | Rows. 0 = as many as fit. A number shows that many, in rows of a readable size (fewer when the tile is too small for them); the rest are counted in "+N more". |
| `warnDays` | number | `7` | Amber from (days before) |
| `alertDays` | number | `1` | Red from (days before). 0: only on the day. |

### Days without — `mirror/dayswithout`

How many days since the last time (an incident, a cigarette, sugar) and the record to beat. Two taps reset it when it happens again; a third undoes it.

![Days without](docs/dayswithout.png)

Uses: `mirror/marks`.

| Option | Type | Default | |
|---|---|---|---|
| `name` | string | `""` | What it counts. As it should read on the card (“Days without sugar”). Counters with the same words share their count on every screen. |
| `since` | string | `""` | Counting since. Optional: the day the run began, if before you set this up, or on a screen without touch. A reset with a tap counts from then; the later of the two wins. |
| `showRecord` | boolean | `true` | Show the record. The longest run before this one, and a bar to beat it. |

### Upkeep — `mirror/upkeep`

Chores that come back every so often (the water filter, the boiler, the smoke alarm’s battery): the ones late or due soon, and nothing otherwise. A tap marks one done.

![Upkeep](docs/upkeep.png)

Uses: `mirror/marks`.

| Option | Type | Default | |
|---|---|---|---|
| `tasks` | list | `[]` | Chores. Each with how often. Same words, same chore on every screen. |
| `aheadDays` | number | `7` | Show from (days before it’s due). 0: only once it’s due. Late ones and the ones never done always show. |
| `rows` | number | `4` | Rows. 0 = as many as fit. A number shows that many, in rows of a readable size (fewer when the tile is too small for them); the rest are counted in "+N more". |
| `layout` | `auto` \| `one-line` \| `detailed` | `"auto"` | Row layout. Automatic: the widget picks by the tile's shape. |

### Compliments — `mirror/compliments`

A phrase that suits the time of day, like the MagicMirror² classic.

![Compliments](docs/compliments.png)

| Option | Type | Default | |
|---|---|---|---|
| `morning` | list | `[]` | Morning (3–12 h). Leave every list empty to use the built-in phrases, in your language. |
| `afternoon` | list | `[]` | Afternoon (12–17 h). Leave every list empty to use the built-in phrases, in your language. |
| `evening` | list | `[]` | Evening and night. Leave every list empty to use the built-in phrases, in your language. |
| `anytime` | list | `[]` | Any time. Leave every list empty to use the built-in phrases, in your language. |
| `changeMs` | duration (ms) | `1800000` | Change every |
| `maxSize` | number | `56` | Largest letter size |
| `align` | `left` \| `center` \| `right` | `"left"` | Alignment |

### Today and tomorrow — `mirror/tasks`

Your to-dos for today and tomorrow, from a Markdown checklist and, optionally, your GitLab issues.

![Today and tomorrow](docs/tasks.png)

| Option | Type | Default | |
|---|---|---|---|
| `file` | string | `"~/tasks.md"` | Checklist file. Markdown with "- [ ] …" boxes under "## Today" and "## Tomorrow"; "@2026-10-14" dates a box. |
| `includeIssues` | boolean | `false` | Add my GitLab issues with a due date. Due today or tomorrow, and every overdue one. |
| `bin` | string | `"glab"` | glab command. The GitLab CLI, already logged in. |
| `showTomorrow` | boolean | `true` | Tomorrow too. Off: only today, for small tiles. |
| `rows` | number | `0` | Rows. 0 = as many as fit. A number shows that many, in rows of a readable size (fewer when the tile is too small for them); the rest are counted in "+N more". |

### Now playing — `mirror/nowplaying`

The song playing on this computer (any MPRIS player on Linux: Spotify, browser, VLC…), with cover and progress. Hidden while nothing plays.

![Now playing](docs/nowplaying.png)

| Option | Type | Default | |
|---|---|---|---|
| `showPaused` | boolean | `false` | Also while paused |
| `prefer` | string | `""` | Preferred player. Part of its MPRIS name; empty = whichever plays. |
| `showCover` | boolean | `true` | Show the cover |

### On this day — `mirror/onthisday`

Selected anniversaries of today from Wikipedia, one at a time.

![On this day](docs/onthisday.png)

| Option | Type | Default | |
|---|---|---|---|
| `lang` | string | `""` | Wikipedia language. A code such as en, es, de; empty = yours. Not every edition has this feed. |
| `changeMs` | duration (ms) | `600000` | Change every |

### Air quality — `mirror/airquality`

Air quality index (European or US), particles, gases and pollen where you are (Open-Meteo).

![Air quality](docs/airquality.png)

| Option | Type | Default | |
|---|---|---|---|
| `index` | `european` \| `us` | `"european"` | Index |
| `onlyAbove` | number | `0` | Only from index. 0: always. Otherwise it takes its turn only when the index reaches this, on its own scale (European: 40 is moderate, 60 poor; US: 100 is unhealthy for sensitive groups). |
| `showPollen` | boolean | `true` | Show pollen |
| `latitude` | number | `0` | Latitude. Leave latitude and longitude at 0 to use the place in Settings. |
| `longitude` | number | `0` | Longitude |

### Earthquakes nearby — `mirror/earthquakes`

Recent earthquakes around you (EMSC) on a polar map, with magnitude, place and time. Hidden when there are none (you can change that).

![Earthquakes nearby](docs/earthquakes.png)

| Option | Type | Default | |
|---|---|---|---|
| `radiusKm` | number | `150` | Radius |
| `days` | number | `30` | Days back |
| `minMagnitude` | number | `1.5` | Minimum magnitude |
| `rows` | number | `4` | Rows. 0 = as many as fit. A number shows that many, in rows of a readable size (fewer when the tile is too small for them); the rest are counted in "+N more". |
| `latitude` | number | `0` | Latitude. Leave latitude and longitude at 0 to use the place in Settings. |
| `longitude` | number | `0` | Longitude |

### Rain radar — `mirror/rainmap`

Latest rain radar (RainViewer) over an OpenStreetMap map, dark or light like the theme, home in the centre. By default only shows while it rains nearby.

![Rain radar](docs/rainmap.png)

| Option | Type | Default | |
|---|---|---|---|
| `onlyWhenRaining` | boolean | `true` | Only while it rains nearby |
| `latitude` | number | `0` | Latitude. Leave latitude and longitude at 0 to use the place in Settings. |
| `longitude` | number | `0` | Longitude |

### Traffic map — `mirror/trafficmap`

Live traffic flow around your place on a TomTom map, dark or light like the theme.

![Traffic map](docs/trafficmap.png)

| Option | Type | Default | |
|---|---|---|---|
| `apiKey` | string | *(secret)* | TomTom API key. Create a free account at tomtom.com and enable Map Display and Traffic APIs. |
| `zoom` | number | `12` | Zoom. Higher numbers show a smaller area in more detail. |
| `latitude` | number | `0` | Latitude. Leave latitude and longitude at 0 to use the place in Settings. |
| `longitude` | number | `0` | Longitude |

## Data sources

### Resets and chores done — `mirror/marks`

When each “days without” counter was reset, its record, and when each upkeep chore was last done, kept in the plugin’s data folder: the same on every screen, read again when a tap changes it. Options are set once in Kiosko → Settings → Data sources.

*No options.*

### Days without and upkeep: taps, and what is kept

*Days without* counts calendar days from its last reset. Where taps reach
(a touch screen, or **Tap** in the editor), the first tap asks and the
second resets it; for a few seconds after, a third tap undoes the reset. A
counter that has never started starts with one tap. The run that ends
becomes the record if it is the longest. On a screen without touch, set the
day it began in its options instead: the later of that day and the last
reset counts.

*Upkeep* shows the chores late, never done, or due within the days you
choose (7 by default), and nothing otherwise, so a tile with other widgets
passes its turn when nothing is due. Each chore has its words, how often
(a number of days, weeks, months or years) and, optionally, when it was
last done; one never done shows as due. A tap on a chore asks "done?", a second
tap on it marks it done today, and a third, a moment after, undoes it. A
month after 31 January is the last day of February. The *Last done* date in
the options does for a screen without touch.

What was reset or done when is kept in one small file of the plugin's data
folder (`marks.json`), the same for every screen, and read again at once
when a tap changes it: counters and chores with the same words share it.
Nothing goes over the network and nothing runs between taps.

**Taps act only on screens that allow it.** A reset or a chore done is
kept and shared on every screen, so these two widgets declare that their
tap acts (`tapActs`), and Kiosko asks them only on screens whose owner
allows it: `"touch": { "mode": "all" }` on the screen, in Kiosko's config
file. With the default (`"navigate"`) a tap on them does what it does on
any tile (the next widget of the tile, or the next page), and nothing is
reset or marked done; their hints ("Tap twice to reset") still show there,
because Kiosko tells widgets whether a screen takes taps, not whether
theirs reach. The same holds for a finger, the editor's **Tap** and
`POST /api/screens/<screen>/tap`. A tap less than 0.7 s after the tile
changed by itself is not taken (the screen's `settleMs`): tap again. These
tiles change once a minute at most, so that is rare. The dates in the
options work everywhere.

### Traffic map: colours and the TomTom key

Green is traffic near free-flow speed, amber slower traffic and red severe
congestion; roads without colour don't necessarily mean clear traffic, as
coverage varies by road.

Create a [TomTom developer account](https://my.tomtom.com/), obtain an API key
with access to Map Display and Traffic, and enter it in the widget options.
TomTom offers a [free tier](https://docs.tomtom.com/pricing); check current
limits and terms. Every refresh requests several map and traffic tiles, so
more widgets or faster refresh intervals increase usage. The default refresh
is every 10 minutes.

## Development

```sh
npm install
npm test          # node:test
npm run check     # TypeScript
npm run build     # dist/index.js, what Kiosko loads
```

To try it in a running Kiosko without publishing: `kiosko plugins link .` and restart Kiosko.

Working on Kiosko and its plugins together: clone them side by side
(`kiosko/` and `kiosko-plugins/kiosko-plugin-mirror/`) and run `npm install` in
`kiosko/`; its workspaces link every plugin found in `../kiosko-plugins`.

## License

MIT
