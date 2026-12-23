/**
 * What the rain radar and the traffic map share: a dark map on a dark theme
 * and a light one on a light theme, with captions and a home marker that
 * read on it.
 */
import type { Graphics, Theme } from '@kiosko/sdk';
import { onLight, readable } from './draw.ts';

export interface MapLook {
  /** Under the tiles, and the ground of the sample map. */
  ground: string;
  /** What the home marker has to stand out from: the ground, or the sea of a light map. */
  against: string;
  /** The band under the captions. */
  band: string;
  ink: string;
  dim: string;
}

const DARK: MapLook = { ground: '#0B0F14', against: '#0B0F14', band: '0,0,0', ink: '#E6EDF5', dim: '#9AA7B5' };
const LIGHT: MapLook = { ground: '#F0F0EC', against: '#C8C8C8', band: '255,255,255', ink: '#1B222B', dim: '#46505B' };
export const mapLook = (light: boolean | undefined): MapLook => (light ? LIGHT : DARK);

/**
 * Is the map on show light? A fetched picture is as it was made: after a
 * change of theme the old one stays until the next comes. The sample follows
 * the theme.
 */
export const isLightMap = (data: { img?: unknown; light?: boolean }, theme: Theme): boolean => (data.img ? Boolean(data.light) : onLight(theme.colors.bg));

/** Home: a ring in the theme's warning colour, as far as it reads on the map. */
export function drawHome(g: Graphics, theme: Theme, look: MapLook, x: number, y: number, r: number): void {
  g.strokeStyle = readable(theme.colors.warn, look.against);
  g.lineWidth = 3;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.stroke();
}
