/**
 * Lists on a wide bar: rows in columns side by side, for the cards whose
 * rows are short (a number and a name) and would leave most of a bar empty.
 */
import { listLayout, type Box, type ListLayout, type ListPlan, type ListSpec } from '@kiosko/sdk';

/** Where each item goes: in rows, and in columns side by side on a wide bar. */
export interface Slots<L extends ListLayout> {
  /** The rows of one column (all columns are alike). */
  plan: ListPlan<L>;
  colW: number;
  /** One box per item shown, column after column. */
  slots: Box[];
  hidden: number;
  /** Where "+N more" goes: under the last column. */
  more: Box | null;
}

const COL_GAP = 24;

/** A tile much taller than wide: rows can be taller there, a few items don't fill it. */
export const isColumn = (box: Pick<Box, 'w' | 'h'>) => box.h >= box.w * 1.6;

/** A bar so wide that `flow` sets columns side by side: few rows in each, which can be taller. */
export const isBar = (box: Pick<Box, 'w' | 'h'>) => box.w >= 900 && box.w >= box.h * 2.8;

export function flow<L extends ListLayout>(box: Box, n: number, options: { rows: number; layout?: string }, spec: ListSpec<L>): Slots<L> {
  const limit = options.rows > 0 ? Math.min(n, options.rows) : n;
  // Columns of at least 560 px on a wide bar, as few as hold the items.
  let cols = isBar(box) ? Math.max(1, Math.min(limit, 4, Math.floor((box.w + COL_GAP) / (560 + COL_GAP)))) : 1;
  cols = Math.max(1, Math.ceil(limit / Math.ceil(limit / cols)));
  const colW = (box.w - COL_GAP * (cols - 1)) / cols;
  const plan = listLayout({ x: box.x, y: box.y, w: colW, h: box.h }, Math.ceil(n / cols), { rows: options.rows > 0 ? Math.ceil(options.rows / cols) : 0, ...(options.layout ? { layout: options.layout } : {}) }, spec);
  const slots: Box[] = [];
  for (let c = 0; c < cols; c++) for (const r of plan.rows) if (slots.length < limit) slots.push({ ...r, x: box.x + c * (colW + COL_GAP), w: colW });
  const hidden = n - slots.length;
  const lastX = box.x + (cols - 1) * (colW + COL_GAP);
  let more: Box | null = null;
  if (hidden > 0 && plan.more) more = { ...plan.more, x: lastX, w: colW };
  else if (hidden > 0 && slots.length) {
    // Cut by the rows asked for, with room under the rows: the line there.
    const bottom = Math.max(...slots.map((r) => r.y + r.h));
    const h = Math.min(24, box.y + box.h - bottom);
    if (h >= 12) more = { x: lastX, y: bottom, w: colW, h };
  }
  return { plan, colW, slots, hidden, more };
}
