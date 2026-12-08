/** For the tests: the panel's own fonts. */
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { themeById, type Theme, type ThemeFonts } from '@kiosko/sdk';
import { GlobalFonts } from '@napi-rs/canvas';

/**
 * The panel's own fonts: Kiosko paints with DejaVu Sans Condensed and DejaVu
 * Sans Mono (from the `dejavu-fonts-ttf` it depends on), but `renderWidget`
 * registers no font, so the other tests paint with whatever the system falls
 * back to (Arial on macOS and Windows). Registered under names of their own;
 * null where the files are not found (the plugin installed on its own).
 */
export const PANEL_FONTS: ThemeFonts | null = register(
  { sans: 'Panel Sans', sansBold: 'Panel Sans Bold', mono: 'Panel Mono', monoBold: 'Panel Mono Bold' },
  ['DejaVuSansCondensed.ttf', 'DejaVuSansCondensed-Bold.ttf', 'DejaVuSansMono.ttf', 'DejaVuSansMono-Bold.ttf'],
);

/**
 * DejaVu Serif, what @napi-rs/canvas falls back to on a Linux without
 * Verdana, Times New Roman or Droid Sans: its letters reach past their
 * advance in other places than the panel's ("y", "f"). Null where not found.
 */
export const SERIF_FONTS: ThemeFonts | null = register(
  { sans: 'Serif Sans', sansBold: 'Serif Sans Bold', mono: 'Serif Mono', monoBold: 'Serif Mono Bold' },
  ['DejaVuSerif.ttf', 'DejaVuSerif-Bold.ttf', 'DejaVuSerif.ttf', 'DejaVuSerif-Bold.ttf'],
);

/** These DejaVu files registered under these names; null if any is missing. */
function register(fonts: ThemeFonts, files: string[]): ThemeFonts | null {
  let dir = '/usr/share/fonts/truetype/dejavu';
  try {
    dir = join(dirname(createRequire(import.meta.url).resolve('dejavu-fonts-ttf/package.json')), 'ttf');
  } catch {
    /* not installed: the system's, if any */
  }
  if (!files.every((f) => existsSync(join(dir, f)))) return null;
  Object.values(fonts).forEach((family, i) => GlobalFonts.registerFromPath(join(dir, files[i]!), family));
  return fonts;
}

/** A theme painted with the panel's own fonts. */
export const panelTheme = (id: string): Theme => ({ ...themeById(id), fonts: PANEL_FONTS! });

/** A theme painted with DejaVu Serif. */
export const serifTheme = (id: string): Theme => ({ ...themeById(id), fonts: SERIF_FONTS! });
