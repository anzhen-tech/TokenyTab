// Free placement for the 常用卡片 grid: every tile has a cell (x, y) and keeps it, so tiles can sit anywhere and leave
// gaps; nothing reflows toward the top-left on its own. Moving or resizing a tile pushes only the tiles it now covers,
// each to the free spot nearest to where it was.

export interface Box {
	x: number;
	y: number;
	w: number;
	h: number;
}

export interface Placeable {
	id: string;
	cw: number;
	ch: number;
	x?: number;
	y?: number;
}

export type Layout = Map<string, Box>;

/** Tallest span a tile may have (rows). */
export const MAX_SPAN_ROWS = 3;

const span = (item: Placeable, cols: number) => ({ w: Math.max(1, Math.min(item.cw, cols)), h: Math.max(1, Math.min(item.ch, MAX_SPAN_ROWS)) });

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const fits = (box: Box, cols: number, taken: Iterable<Box>) => {
	if (box.x < 0 || box.y < 0 || box.x + box.w > cols) return false;
	for (const t of taken) if (overlaps(box, t)) return false;
	return true;
};

/** Rows the layout spans. */
export function rowsOf(layout: Layout): number {
	let rows = 0;
	for (const b of layout.values()) rows = Math.max(rows, b.y + b.h);
	return rows;
}

/** The free w×h spot closest to (x0, y0) (rows weigh double), rows growing as needed; ties go up, then left. */
function nearestFree(w: number, h: number, x0: number, y0: number, cols: number, taken: Box[], maxRows = Number.POSITIVE_INFINITY): Box | undefined {
	const limit = Math.min(maxRows, Math.max(y0, ...taken.map((t) => t.y + t.h), 0) + h + 1);
	let best: Box | undefined;
	let bestScore = Number.POSITIVE_INFINITY;
	for (let y = 0; y + h <= limit; y++)
		for (let x = 0; x + w <= cols; x++) {
			const box = { x, y, w, h };
			if (!fits(box, cols, taken)) continue;
			const score = 2 * (y - y0) ** 2 + (x - x0) ** 2;
			if (score < bestScore) {
				best = box;
				bestScore = score;
			}
		}
	return best;
}

/** First free w×h spot in reading order within `maxRows` rows (unbounded: always found below the last tile). */
export function firstFree(layout: Layout, cols: number, w: number, h: number, maxRows = Number.POSITIVE_INFINITY): Box | undefined {
	const taken = [...layout.values()];
	const limit = Math.min(maxRows, rowsOf(layout) + h);
	for (let y = 0; y + h <= limit; y++)
		for (let x = 0; x + w <= cols; x++) if (fits({ x, y, w, h }, cols, taken)) return { x, y, w, h };
	return undefined;
}

/**
 * Positions for every item: stored cells are kept when they still fit (the column count can change) and do not
 * collide; items without one, or whose cell is taken, go to the first free spot in reading order.
 */
export function pack(items: Placeable[], cols: number): Layout {
	const layout: Layout = new Map();
	const rest: Placeable[] = [];
	for (const item of items) {
		const { w, h } = span(item, cols);
		const box = item.x !== undefined && item.y !== undefined ? { x: item.x, y: item.y, w, h } : undefined;
		if (box && fits(box, cols, layout.values())) layout.set(item.id, box);
		else rest.push(item);
	}
	for (const item of rest) {
		const { w, h } = span(item, cols);
		const box = firstFree(layout, cols, w, h);
		if (box) layout.set(item.id, box);
	}
	return layout;
}

/**
 * `id` at `box`; every other tile keeps its cell in `base` when it is still free, and the ones `box` now covers move
 * to the free spot nearest their old cell.
 */
export function placeWith(items: Placeable[], cols: number, id: string, box: Box, base: Layout): Layout {
	const layout: Layout = new Map([[id, box]]);
	const moved: Placeable[] = [];
	const others = items.filter((i) => i.id !== id).sort((a, b) => (base.get(a.id)?.y ?? 0) - (base.get(b.id)?.y ?? 0) || (base.get(a.id)?.x ?? 0) - (base.get(b.id)?.x ?? 0));
	for (const item of others) {
		const { w, h } = span(item, cols);
		const at = base.get(item.id);
		const cell = at && { x: at.x, y: at.y, w, h };
		if (cell && fits(cell, cols, layout.values())) layout.set(item.id, cell);
		else moved.push(item);
	}
	for (const item of moved) {
		const { w, h } = span(item, cols);
		const at = base.get(item.id) ?? box;
		const spot = nearestFree(w, h, at.x, at.y, cols, [...layout.values()]);
		if (spot) layout.set(item.id, spot);
	}
	return layout;
}

/** Drop rows no tile touches, so moving the last tile off a row does not leave a blank band. */
export function withoutEmptyRows(layout: Layout): Layout {
	const rows = rowsOf(layout);
	const used = new Array<boolean>(rows).fill(false);
	for (const b of layout.values()) for (let y = b.y; y < b.y + b.h; y++) used[y] = true;
	const shift = used.map((_, y) => used.slice(0, y).filter((u) => !u).length);
	return new Map([...layout].map(([id, b]) => [id, { ...b, y: b.y - shift[b.y] }]));
}
