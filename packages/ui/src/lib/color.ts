// Colour maths for the colour picker: hex text in and out, and the HSV the
// picker's square and hue slider work in. Ported from the picker our other
// apps share (Dice UI's colour picker), trimmed to the hex Titan stores.

/** Red, green and blue from 0 to 255, and alpha from 0 to 1. */
export interface Rgba {
	a: number;
	b: number;
	g: number;
	r: number;
}

/** Hue 0 to 360, saturation and value 0 to 100, alpha 0 to 1. */
export interface Hsva {
	a: number;
	h: number;
	s: number;
	v: number;
}

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** Reads `#rgb`, `#rrggbb` or `#rrggbbaa` (the `#` is optional). */
export function parseHex(text: string | null | undefined): Rgba | null {
	const [, raw] = HEX_RE.exec((text ?? "").trim()) ?? [];
	if (!raw) {
		return null;
	}
	const digits = raw.length === 3 ? [...raw].map((d) => d + d).join("") : raw;
	const byte = (at: number) => Number.parseInt(digits.slice(at, at + 2), 16);
	return {
		a: digits.length === 8 ? byte(6) / 255 : 1,
		b: byte(4),
		g: byte(2),
		r: byte(0),
	};
}

const RGB_RE =
	/^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/i;

/** A hex, or CSS `rgb()` / `rgba()` (the HUD's defaults come that way). */
export function parseColor(text: string | null | undefined): Rgba | null {
	const hex = parseHex(text);
	if (hex) {
		return hex;
	}
	const [, r, g, b, a, percent] = RGB_RE.exec((text ?? "").trim()) ?? [];
	if (!(r && g && b)) {
		return null;
	}
	const alpha = a === undefined ? 1 : Number(a) / (percent ? 100 : 1);
	const byte = (n: string) => Math.min(255, Number(n));
	return {
		a: Math.min(1, Math.max(0, alpha)),
		b: byte(b),
		g: byte(g),
		r: byte(r),
	};
}

const toHex = (n: number) =>
	Math.round(Math.min(255, Math.max(0, n)))
		.toString(16)
		.padStart(2, "0");

/**
 * Lowercase `#rrggbb`, or `#rrggbbaa` when `alpha` is on and the colour is
 * see-through.
 */
export function toHexString(color: Rgba, alpha = false): string {
	const base = `#${toHex(color.r)}${toHex(color.g)}${toHex(color.b)}`;
	return alpha && color.a < 1 ? `${base}${toHex(color.a * 255)}` : base;
}

/** Hue in sixths of a turn for the largest channel; 0 for greys. */
function hueSixths(r: number, g: number, b: number, max: number, diff: number) {
	if (diff === 0) {
		return 0;
	}
	if (max === r) {
		return (g - b) / diff;
	}
	if (max === g) {
		return (b - r) / diff + 2;
	}
	return (r - g) / diff + 4;
}

/** Unrounded, so a hex survives the trip through HSV and back. */
export function rgbToHsv(color: Rgba): Hsva {
	const r = color.r / 255;
	const g = color.g / 255;
	const b = color.b / 255;
	const max = Math.max(r, g, b);
	const diff = max - Math.min(r, g, b);
	let h = (hueSixths(r, g, b, max, diff) % 6) * 60;
	if (h < 0) {
		h += 360;
	}
	return {
		a: color.a,
		h,
		s: max === 0 ? 0 : (diff / max) * 100,
		v: max * 100,
	};
}

export function hsvToRgb(hsv: Hsva): Rgba {
	const s = hsv.s / 100;
	const v = hsv.v / 100;
	const channel = (n: number) => {
		const k = (n + hsv.h / 60) % 6;
		return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255);
	};
	return { a: hsv.a, b: channel(1), g: channel(3), r: channel(5) };
}

/** Same colour once both are written as hex (so rounding does not count). */
export function sameColor(a: Rgba, b: Rgba, alpha = false): boolean {
	return toHexString(a, alpha) === toHexString(b, alpha);
}
