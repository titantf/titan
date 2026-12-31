// The sidebar tree's and flyouts' rules (nav-flyout.tsx, nav-flyout-panel.tsx,
// nav-children.tsx, nav-drill.tsx; titan#893), kept apart from React so they
// can be tested.

/** A pointer resting this long on a row or item opens its flyout (no flicker). */
export const FLYOUT_OPEN_MS = 140;
/** Leaving the row and every flyout closes them this much later, so the
 *  pointer can cross the gaps between them. */
export const FLYOUT_CLOSE_MS = 220;
/** While the pointer heads for an open sub-flyout across other items, the
 *  item under it waits this long before it takes over (the safe path). */
export const FLYOUT_SAFE_MS = 320;
/** The flyout's distance from the open rail's edge and the window's edges. */
export const FLYOUT_GAP = 8;
/** A sub-flyout's distance from the flyout it comes out of. */
export const SUB_GAP = 4;

/** A page in the menu tree: its pages under it, to any depth. */
export interface TreeNode {
	href: string;
	pages?: readonly TreeNode[];
}

/** The tree without the entries `keep` turns down, at every depth. */
export function pruneTree<T extends { pages?: T[] }>(
	items: readonly T[],
	keep: (item: T) => boolean
): T[] {
	return items
		.filter(keep)
		.map((item) =>
			item.pages ? { ...item, pages: pruneTree(item.pages, keep) } : item
		);
}

/**
 * The hrefs from the top of `items` down to the open page, the deepest match
 * winning: every entry but the last is a parent to show open, the last is
 * the page itself. Of two pages side by side the closer address wins
 * (`/market/orders` over `/market`). Empty when none is open.
 */
export function openTrail(
	items: readonly TreeNode[],
	isOpen: (href: string) => boolean
): string[] {
	let best: string[] = [];
	for (const item of items) {
		const below = openTrail(item.pages ?? [], isOpen);
		let path: string[] = [];
		if (below.length > 0) {
			path = [item.href, ...below];
		} else if (isOpen(item.href)) {
			path = [item.href];
		}
		const closer =
			path.length === best.length &&
			(path.at(-1)?.length ?? 0) > (best.at(-1)?.length ?? 0);
		if (path.length > best.length || closer) {
			best = path;
		}
	}
	return best;
}

/** Ctrl, Alt or Cmd with an arrow is the browser's own (Back, Forward), not
 *  the menu's. */
export const isMenuKey = (event: {
	altKey: boolean;
	ctrlKey: boolean;
	metaKey: boolean;
}): boolean => !(event.altKey || event.ctrlKey || event.metaKey);

/**
 * What a key does inside a flyout of `count` links, from link `index` (-1:
 * none of them). A number is the link to focus (the ends wrap round);
 * "open" opens the focused link's own flyout (`hasPages`), "back" closes
 * this one and goes back to where it came from, "close-all" closes every
 * flyout and goes back to the row; null leaves the key alone (letters).
 */
export function flyoutStep(
	key: string,
	index: number,
	count: number,
	hasPages = false
): number | "open" | "back" | "close-all" | null {
	switch (key) {
		case "Escape":
		case "Tab":
			return "close-all";
		case "ArrowLeft":
			return "back";
		case "ArrowRight":
			return hasPages ? "open" : null;
		default:
			break;
	}
	if (count <= 0) {
		return null;
	}
	switch (key) {
		case "ArrowDown":
			return index < 0 ? 0 : (index + 1) % count;
		case "ArrowUp":
			return index <= 0 ? count - 1 : index - 1;
		case "Home":
			return 0;
		case "End":
			return count - 1;
		default:
			return null;
	}
}

/**
 * What a key does on a sidebar row with pages under it. Right opens its
 * pages: into the open group below it, or its flyout while the group is
 * shut. Left shuts them again; Esc closes the flyout.
 */
export function rowStep(
	key: string,
	{ expanded, open }: { expanded: boolean; open: boolean }
): "open" | "first-child" | "close" | "collapse" | null {
	if (key === "ArrowRight") {
		return expanded ? "first-child" : "open";
	}
	if (key === "ArrowLeft") {
		if (open) {
			return "close";
		}
		return expanded ? "collapse" : null;
	}
	if (key === "Escape" && open) {
		return "close";
	}
	return null;
}

/**
 * The flyout's top: level with its row, moved up only as far as it must to
 * stay `gap` inside a window `viewport` tall, and never above the top edge.
 */
export function flyoutTop(
	rowTop: number,
	height: number,
	viewport: number,
	gap = FLYOUT_GAP
): number {
	return Math.max(gap, Math.min(rowTop, viewport - gap - height));
}

/**
 * The flyout's left edge: `gap` past the open rail. `railLeft` and `pad`
 * are the rail's left edge and left padding; `openWidth` its icons and labels
 * (`--rail-open-width`, src/rail.css), also while it is still opening. The
 * quiet look's rail is always open at its own width: pass its right edge.
 */
export function flyoutLeft({
	gap = FLYOUT_GAP,
	openWidth,
	pad,
	quietRight,
	railLeft,
}: {
	gap?: number;
	openWidth: number;
	pad: number;
	quietRight?: number;
	railLeft: number;
}): number {
	if (quietRight !== undefined) {
		return quietRight + gap;
	}
	return railLeft + pad + openWidth + gap;
}

/**
 * A sub-flyout's left edge: just right of the flyout it comes out of
 * (`parent`), or just left of it when a window `viewport` wide has no room
 * there, `width` being the sub-flyout's own.
 */
export function subFlyoutLeft(
	parent: { left: number; right: number },
	width: number,
	viewport: number,
	gap = SUB_GAP
): number {
	const right = parent.right + gap;
	if (right + width <= viewport - FLYOUT_GAP) {
		return right;
	}
	const left = parent.left - gap - width;
	return left >= FLYOUT_GAP
		? left
		: Math.max(FLYOUT_GAP, viewport - FLYOUT_GAP - width);
}

export interface Point {
	x: number;
	y: number;
}

const side = (p: Point, a: Point, b: Point) =>
	(p.x - b.x) * (a.y - b.y) - (a.x - b.x) * (p.y - b.y);

/**
 * The safe path: true while a pointer that moved from `from` to `to` is
 * heading into the open sub-flyout `sub`, inside the triangle from where it
 * was to the sub-flyout's near edge. The item it crosses on the way then
 * waits (FLYOUT_SAFE_MS) instead of closing the sub-flyout under it.
 */
export function inSafePath(
	from: Point,
	to: Point,
	sub: { bottom: number; left: number; right: number; top: number }
): boolean {
	const edge = from.x <= sub.left ? sub.left : sub.right;
	const top = { x: edge, y: sub.top };
	const bottom = { x: edge, y: sub.bottom };
	const d1 = side(to, from, top);
	const d2 = side(to, top, bottom);
	const d3 = side(to, bottom, from);
	const negative = d1 < 0 || d2 < 0 || d3 < 0;
	const positive = d1 > 0 || d2 > 0 || d3 > 0;
	return !(negative && positive);
}
