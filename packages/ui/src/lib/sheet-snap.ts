/*
 * Where the bottom sheet (components/bottom-sheet.tsx) stops. Since 12 Dec
 * 2026 (Jia Wei: no drawer is ever page-tall) it rests at half the visible
 * screen and does not grow past it; its list scrolls inside instead. Only
 * with the keyboard up does it take the room left above the keyboard, so the
 * composer stays in view. Plain numbers, so the rules are unit-tested
 * without a browser. `settleSheet` and `placeSheet` still take any two stops.
 */

export type SheetStop = "half" | "full";

export interface SheetHeights {
	full: number;
	half: number;
}

/** Room left above the sheet while the keyboard is up, so the page still shows (px). */
export const SHEET_TOP_GAP = 40;
/** The resting height, as a share of the visible screen: at most half. */
const HALF_SHARE = 0.5;
/** How far ahead a release is projected, per px/ms of speed (ms). */
const PROJECT_MS = 180;
/** A flick down at least this fast (px/ms) from the half stop closes it. */
export const SHEET_CLOSE_SPEED = 0.55;
/** Let go below this share of the half stop, it closes. */
const CLOSE_SHARE = 0.6;

/**
 * The stops for a visible screen `viewport` px tall. Both are half the
 * screen: a pull up only gives a little and springs back.
 */
export function sheetHeights(viewport: number): SheetHeights {
	const half = Math.min(
		sheetTypingHeight(viewport),
		Math.round(viewport * HALF_SHARE)
	);
	return { full: half, half };
}

/** The sheet's height while the keyboard is up: the room above it, less the gap. */
export function sheetTypingHeight(viewport: number): number {
	return Math.max(0, Math.round(viewport - SHEET_TOP_GAP));
}

/**
 * Where a sheet let go at `height` px (its visible part) settles. `speed`
 * is the finger's speed at release in px/ms, positive while moving down.
 */
export function settleSheet(
	height: number,
	speed: number,
	{ full, half }: SheetHeights
): SheetStop | "closed" {
	if (speed > SHEET_CLOSE_SPEED && height <= half + 8) {
		return "closed";
	}
	const projected = height - speed * PROJECT_MS;
	if (projected < half * CLOSE_SHARE) {
		return "closed";
	}
	return projected < (half + full) / 2 ? "half" : "full";
}

/**
 * The sheet's height and downward shift for a drag that would show
 * `visible` px of it: it grows between the stops, slides down below the
 * half stop, and only gives a little past the full one.
 */
export function placeSheet(
	visible: number,
	{ full, half }: SheetHeights
): { height: number; shift: number } {
	if (visible > full) {
		return { height: full + (visible - full) / 5, shift: 0 };
	}
	if (visible >= half) {
		return { height: visible, shift: 0 };
	}
	return { height: half, shift: half - Math.max(0, visible) };
}
