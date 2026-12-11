// User-chosen name colours (Titan+ `namecolor_site`) and item rarity colours
// are arbitrary hex values. Shown raw they fail contrast on one of the two
// themes (#22C55E is 2.3:1 on white, #000080 is unreadable on black), so every
// coloured name goes through `readableColor()`: the hue is kept, and the colour
// is darkened (light theme) or lightened (dark theme) just enough to reach
// WCAG AA 4.5:1 against the lightest/darkest surface it is drawn on.

import type { CSSProperties } from "react";
import type { Rgb } from "./contrast";
import { BLACK, shiftToContrast, toRgb, WHITE } from "./contrast";

export { contrastRatio, MIN_CONTRAST } from "./contrast";

/** Worst-case surfaces: light `--muted` (oklch .97) and dark hover/popover. */
const LIGHT_SURFACE: Rgb = [245, 245, 245];
const DARK_SURFACE: Rgb = [31, 31, 31];

const HEX_RE = /^#?(?<hex>[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/iu;

/** `"22C55E"`, `"#22c55e"`, `"#2c5"`, `"22c55eff"` → `"#22c55e"`; anything else → null. */
export function normalizeHex(raw: string | null | undefined): string | null {
	const match = raw ? HEX_RE.exec(raw.trim()) : null;
	if (!match?.[1]) {
		return null;
	}
	let hex = match[1].toLowerCase();
	if (hex.length === 3) {
		hex = [...hex].map((ch) => ch + ch).join("");
	}
	return `#${hex.slice(0, 6)}`;
}

/** Theme variants of a colour, each readable on its theme's surfaces. */
export function readablePair(
	raw: string | null | undefined
): { light: string; dark: string } | null {
	const hex = normalizeHex(raw);
	if (!hex) {
		return null;
	}
	const rgb = toRgb(hex);
	return {
		dark: shiftToContrast(rgb, DARK_SURFACE, WHITE),
		light: shiftToContrast(rgb, LIGHT_SURFACE, BLACK),
	};
}

const cache = new Map<string, string | undefined>();

/**
 * CSS colour for a user/rarity hex that passes AA in both themes
 * (`light-dark()` follows the `color-scheme` next-themes sets on <html>).
 * Invalid input → undefined (inherit the normal text colour).
 */
export function readableColor(raw: string | null | undefined) {
	const key = raw ?? "";
	if (cache.has(key)) {
		return cache.get(key);
	}
	const pair = readablePair(raw);
	let value: string | undefined;
	if (pair) {
		value =
			pair.light === pair.dark
				? pair.light
				: `light-dark(${pair.light}, ${pair.dark})`;
	}
	if (cache.size < 512) {
		cache.set(key, value);
	}
	return value;
}

/** `style` prop for a coloured user name; undefined when there is no valid colour. */
export function nameColorStyle(
	raw: string | null | undefined
): CSSProperties | undefined {
	const color = readableColor(raw);
	return color ? { color } : undefined;
}
