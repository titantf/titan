export const LOGO_TRANSFORM: { scale: number; x: number; y: number };
export const LOGO_FILLS: string[];
export const LOGO_STROKES: string[];
export const LOGO_RING: { cx: number; cy: number; r: number };
/** Draws the titan mark in white, centred in a `size` square. */
export function drawLogo(
	ctx: CanvasRenderingContext2D,
	size: number,
	fill?: number,
	grow?: number
): void;
