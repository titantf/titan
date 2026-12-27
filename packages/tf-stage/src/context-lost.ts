// Kept apart from kit.ts, whose loaders of three.js would come along into the
// first load of every page that only needs these two.

/**
 * How often a 3D view starts again after its graphics were lost. A phone
 * that takes them back a third time is short of memory: the view's picture
 * stays.
 */
export const MOST_LOSSES = 2;

/**
 * Runs `lost` when the browser takes the canvas's graphics away: too many 3D
 * pages open, a phone that needs the memory, a driver that restarts. Nothing
 * is drawn from then on, so the view shows its picture or starts again on a
 * new canvas. Returns the stop; call it before the view gives the graphics
 * back itself.
 */
export function onContextLost(
	canvas: EventTarget,
	lost: () => void
): () => void {
	canvas.addEventListener("webglcontextlost", lost, { once: true });
	return () => canvas.removeEventListener("webglcontextlost", lost);
}
