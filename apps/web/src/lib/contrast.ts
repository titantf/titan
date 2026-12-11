// WCAG colour maths shared by every place that turns a chosen colour into a
// readable one: coloured user names (name-color.ts) and the navigation bar
// colour (navbar.ts). Colours are 8-bit sRGB triples or "#rrggbb" strings.

/** WCAG AA for normal-size text. */
export const MIN_CONTRAST = 4.5;

export type Rgb = [number, number, number];

export const WHITE: Rgb = [255, 255, 255];
export const BLACK: Rgb = [0, 0, 0];

/** "#rrggbb" (already normalised) to a triple. */
export const toRgb = (hex: string): Rgb => [
	Number.parseInt(hex.slice(1, 3), 16),
	Number.parseInt(hex.slice(3, 5), 16),
	Number.parseInt(hex.slice(5, 7), 16),
];

export const toHex = (rgb: Rgb) =>
	`#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

const channel = (v: number) => {
	const s = v / 255;
	return s <= 0.040_45 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

const luminance = ([r, g, b]: Rgb) =>
	0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

/** WCAG contrast ratio between two colours. */
export function contrastRatio(a: string | Rgb, b: string | Rgb): number {
	const la = luminance(typeof a === "string" ? toRgb(a) : a);
	const lb = luminance(typeof b === "string" ? toRgb(b) : b);
	const [hi, lo] = la > lb ? [la, lb] : [lb, la];
	return (hi + 0.05) / (lo + 0.05);
}

/** `from` moved a share `t` (0 to 1) of the way to `to`, in sRGB as browsers blend. */
export const mix = (from: Rgb, to: Rgb, t: number): Rgb => [
	from[0] + (to[0] - from[0]) * t,
	from[1] + (to[1] - from[1]) * t,
	from[2] + (to[2] - from[2]) * t,
];

/**
 * The smallest shift of `color` toward `toward` that reads at `min` or more
 * on `surface`, as "#rrggbb". `toward` is white or black, so the far end
 * always passes against a surface of the other half.
 */
export function shiftToContrast(
	color: Rgb,
	surface: Rgb,
	toward: Rgb,
	min = MIN_CONTRAST
): string {
	if (contrastRatio(color, surface) >= min) {
		return toHex(color);
	}
	let lo = 0;
	let hi = 1;
	for (let i = 0; i < 16; i += 1) {
		const mid = (lo + hi) / 2;
		if (contrastRatio(mix(color, toward, mid), surface) >= min) {
			hi = mid;
		} else {
			lo = mid;
		}
	}
	// Round up a hair, and on while 8-bit rounding still lands just under.
	let t = Math.min(1, hi + 0.01);
	let hex = toHex(mix(color, toward, t));
	while (t < 1 && contrastRatio(hex, surface) < min) {
		t = Math.min(1, t + 0.01);
		hex = toHex(mix(color, toward, t));
	}
	return hex;
}
