// The titan.tf mark (public/brand/kit/icon/titan-icon-*.svg) as canvas paths,
// for the coin's struck face. Coordinates are the icon's own (a 1080 box,
// drawn through LOGO_TRANSFORM); one shared source so the coin face and the
// brand kit never drift apart.

/** translate(181.29 186.60) scale(0.66429), from the brand icon. */
export const LOGO_TRANSFORM = { scale: 0.664_29, x: 181.29, y: 186.6 };

/** Solid shapes of the mark (filled, with a 5 unit round outline). */
export const LOGO_FILLS = [
	"M532.2 1024.5 451.2 910.8 484 355.8l48.3-11.7z",
	"M484 355.8 368.7 331.4l21.5-64.8c.7-2 2.5-3.4 4.6-3.4l142-4.7z",
	"M542.2 1024.5V344.1l48.3 11.7 32.8 555z",
	"m590.5 355.7-53.7-97.2 142.9 4.7c2.1.1 3.9 1.4 4.6 3.4l21.5 64.8z",
];

/** Line work of the mark (20 units wide). */
export const LOGO_STROKES = [
	"M493.3 258.5v-144M581.3 258.5v-144",
	"m613.3 912.6 129.3-23.7c1-.2 1.8-1.2 1.6-2.2l-51.4-420.4c-.1-1 .5-2 1.5-2.2l188-43.2c.9-.2 1.6-1 1.6-1.9V297.2c0-1.3-1.2-2.2-2.4-2l-175.7 36.1-115.3 24.4",
	"m456.7 910.8-119.3-21.9c-1-.2-1.8-1.2-1.6-2.2l51.4-420.4c.1-1-.5-2-1.5-2.2l-188-43.2c-.9-.2-1.6-1-1.6-1.9V297.2c0-1.3 1.2-2.2 2.4-2l175.7 36.1L484 355.8",
	"m743.9 884.1-36.7-419.7M336.1 884.1l36.7-419.7",
];

/** The head ring: centre and radius, drawn 40 units wide. */
export const LOGO_RING = { cx: 536.8, cy: 97.8, r: 42.3 };

/**
 * Draws the mark in white on `ctx`, centred in a `size` square and scaled
 * to `fill` of it. `grow` widens every line (in icon units) for a softer,
 * wider version of the same mark (the emboss shoulders).
 */
export function drawLogo(ctx, size, fill = 0.62, grow = 0) {
	ctx.save();
	const k = (size * fill) / 1080;
	ctx.translate(size / 2 - 540 * k, size / 2 - 540 * k);
	ctx.scale(k, k);
	ctx.translate(LOGO_TRANSFORM.x, LOGO_TRANSFORM.y);
	ctx.scale(LOGO_TRANSFORM.scale, LOGO_TRANSFORM.scale);
	ctx.fillStyle = "#fff";
	ctx.strokeStyle = "#fff";
	ctx.lineCap = "round";
	ctx.lineJoin = "round";
	ctx.lineWidth = 5 + grow;
	for (const d of LOGO_FILLS) {
		const p = new Path2D(d);
		ctx.fill(p);
		ctx.stroke(p);
	}
	ctx.lineWidth = 20 + grow;
	for (const d of LOGO_STROKES) {
		ctx.stroke(new Path2D(d));
	}
	ctx.lineWidth = 40 + grow;
	ctx.beginPath();
	ctx.arc(LOGO_RING.cx, LOGO_RING.cy, LOGO_RING.r, 0, Math.PI * 2);
	ctx.stroke();
	ctx.restore();
}
