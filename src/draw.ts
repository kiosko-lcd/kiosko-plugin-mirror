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

/** WCAG relative luminance, 0..1. */
function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two colours, 1..21. */
export function contrast(a: string, b: string): number {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** A light ground, that black reads better on than white. */
export const onLight = (ground: string) => contrast('#000000', ground) > contrast('#FFFFFF', ground);

/** `color`, darkened or lightened just enough to read on `ground` (4.5:1, WCAG's for text). */
export function readable(color: string, ground: string): string {
  const to = onLight(ground) ? '#000000' : '#FFFFFF';
  let c = color;
  for (let t = 0.05; contrast(c, ground) < 4.5 && t <= 1; t += 0.05) c = mix(color, to, t);
  return c;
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

/**
 * How far in from its ends a text is kept for its ink to stay between them,
 * in whole pixels: the kit fits a text by its advance, but its first letter
 * may start right on its origin or before it (a "T", a "J") and its last one
 * end past its width (a bold "r"). Measured with the font that paints it,
 * with a pixel to spare on the left: each system paints with its own font
 * and hinting.
 */
function ink(g: Graphics, text: string, f: { size: number; family: string }): { left: number; right: number } {
  const chars = [...text];
  if (!chars.length) return { left: 0, right: 0 };
  g.save();
  g.font = `${f.size}px "${f.family}"`;
  const first = g.measureText(chars[0]!);
  const last = g.measureText(chars.at(-1)!);
  g.restore();
  return { left: Math.max(0, Math.ceil(first.actualBoundingBoxLeft) + 1), right: Math.max(0, Math.ceil(last.actualBoundingBoxRight - last.width)) };
}

/** A line of text at (x, baseline y), cut with "…" to `maxW` by its ink. Returns how far it reaches from `x`. */
export function line(g: Graphics, ctx: Ctx, text: string, x: number, y: number, maxW: number, s: TextStyle): number {
  if (maxW <= 0 || !text) return 0;
  const f = font(ctx, s);
  const whole = ink(g, text, f);
  const cut = ctx.kit.truncate(g, text, Math.max(0, maxW - whole.left - whole.right), f);
  const { left, right } = cut === text ? whole : ink(g, cut, f);
  const shift = s.align === 'right' ? -right : s.align === 'center' ? 0 : left;
  ctx.kit.drawTracked(g, cut, x + shift, y, f);
  return Math.abs(shift) + ctx.kit.measureTracked(g, cut, f);
}

/** The largest size, from `size` down to `min`, at which `text` fits `maxW` (by its ink, as `line` cuts it). */
export function fit(g: Graphics, ctx: Ctx, text: string, maxW: number, size: number, min: number, bold = false): number {
  const f = { size, family: bold ? ctx.theme.fonts.sansBold : ctx.theme.fonts.sans };
  // Measured at the largest size: smaller, a letter hangs out no further.
  const { left, right } = ink(g, text, f);
  return ctx.kit.fitSize(g, text, Math.max(1, maxW - left - right), f, min);
}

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
