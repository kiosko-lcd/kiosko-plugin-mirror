/**
 * Small drawing helpers of the "days without" counter and the upkeep list:
 * colours blended from the theme's, and a line of text cut to its width.
 */
import type { Graphics, RenderContext, Theme } from '@kiosko/sdk';

function rgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const f = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6);
  const n = Number.parseInt(f, 16);
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [128, 128, 128];
}

/** `a` blended into `b` by `t` (0 = a, 1 = b). */
export function mix(a: string, b: string, t: number): string {
  const [r1, g1, b1] = rgb(a);
  const [r2, g2, b2] = rgb(b);
  const k = Math.max(0, Math.min(1, t));
  const c = (x: number, y: number) => Math.round(x + (y - x) * k).toString(16).padStart(2, '0');
  return `#${c(r1, r2)}${c(g1, g2)}${c(b1, b2)}`;
}

/** The e-ink themes: greys only, so what colour says is said in words too. */
export const isInk = (theme: Theme) => theme.id.startsWith('ink');

export interface TextStyle {
  size: number;
  color: string;
  bold?: boolean;
  align?: 'left' | 'right' | 'center';
}

type Ctx = Pick<RenderContext<unknown, unknown>, 'kit' | 'theme'>;

const font = (ctx: Ctx, s: TextStyle) => ({ size: s.size, family: s.bold ? ctx.theme.fonts.sansBold : ctx.theme.fonts.sans, color: s.color, ...(s.align ? { align: s.align } : {}) });

export const measure = (g: Graphics, ctx: Ctx, text: string, s: Omit<TextStyle, 'color'>) => ctx.kit.measureTracked(g, text, font(ctx, { ...s, color: '#000' }));

/** A line of text at (x, baseline y), cut with "…" to `maxW`. Returns its width. */
export function line(g: Graphics, ctx: Ctx, text: string, x: number, y: number, maxW: number, s: TextStyle): number {
  if (maxW <= 0 || !text) return 0;
  const f = font(ctx, s);
  const cut = ctx.kit.truncate(g, text, maxW, f);
  ctx.kit.drawTracked(g, cut, x, y, f);
  return ctx.kit.measureTracked(g, cut, f);
}

/** The largest size, from `size` down to `min`, at which `text` fits `maxW`. */
export const fit = (g: Graphics, ctx: Ctx, text: string, maxW: number, size: number, min: number, bold = false) =>
  ctx.kit.fitSize(g, text, Math.max(1, maxW), { size, family: bold ? ctx.theme.fonts.sansBold : ctx.theme.fonts.sans }, min);

/** A rounded bar from x to x+w, filled to `frac`. */
export function bar(g: Graphics, x: number, y: number, w: number, h: number, frac: number, track: string, fill: string): void {
  const r = h / 2;
  // On whole pixels: a pill at a fraction of a pixel smudges one pixel past its ends.
  const top = Math.round(y);
  const round = (bx: number, bw: number) => {
    g.beginPath();
    g.roundRect(bx, top, Math.max(bw, h), h, r);
    g.fill();
  };
  g.fillStyle = track;
  round(x, w);
  const f = Math.max(0, Math.min(1, frac));
  if (f > 0) {
    g.fillStyle = fill;
    round(x, w * f);
  }
}
