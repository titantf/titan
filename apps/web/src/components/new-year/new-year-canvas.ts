import { COLORS, type Stage } from "@/lib/fireworks";
import { SNOW } from "@/lib/seasonal-theme";

/** The theme's colours, `--ny-0` and on (new-year.css). */
export function readPalette(): string[] {
	const style = getComputedStyle(document.documentElement);
	return Array.from(
		{ length: COLORS },
		(_, i) => style.getPropertyValue(`--ny-${i}`).trim() || "#fff"
	);
}

/** Makes a full-screen canvas as large as the window, ready to draw on. */
export function fitCanvas(
	canvas: HTMLCanvasElement,
	ctx: CanvasRenderingContext2D
): Stage {
	const width = window.innerWidth;
	const height = window.innerHeight;
	const phone = width < SNOW.phoneWidth;
	// Fewer pixels to clear on a big screen; sparks do not need them.
	const dpr = Math.min(window.devicePixelRatio || 1, phone ? 2 : 1.5);
	canvas.width = Math.round(width * dpr);
	canvas.height = Math.round(height * dpr);
	ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
	return { height, phone, width };
}
