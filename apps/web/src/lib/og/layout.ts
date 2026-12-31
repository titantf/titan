/**
 * Measures and colour steps of the share cards (Designer 2 mockups,
 * Shared/seo-1214/og). Pure, bun-tested in layout.test.ts: the cards
 * (cards.tsx) only read these numbers.
 */
import { channels, OG_SIZE } from "./theme";

/** A text size and how many lines it may take before an ellipsis. */
export interface TextStep {
	lines: number;
	size: number;
}

/** Characters as a reader counts them (an emoji or accented letter is one). */
const length = (text: string): number => [...text].length;

/**
 * The first step whose limit holds `text`, else the last step. `steps` are
 * [most characters, size, lines], the last limit being Infinity.
 */
export function stepFor(
	text: string,
	steps: readonly (readonly [number, number, number])[]
): TextStep {
	const n = length(text);
	const hit = steps.find(([max]) => n <= max) ?? steps.at(-1);
	return { lines: hit?.[2] ?? 1, size: hit?.[1] ?? 50 };
}

/** Item name: 92px up to 7 characters, 66px up to 14, 50px on up to three lines. */
export const itemNameStep = (name: string): TextStep =>
	stepFor(name, [
		[7, 92, 1],
		[14, 66, 2],
		[Number.POSITIVE_INFINITY, 50, 3],
	]);

/** Thread title: 76px up to 24 characters, 60px up to 48, 46px beyond; four lines at most. */
export const threadTitleStep = (title: string): TextStep =>
	stepFor(title, [
		[24, 76, 4],
		[48, 60, 4],
		[Number.POSITIVE_INFINITY, 46, 4],
	]);

/** About how wide a letter of the title font is, as a part of the text size. */
function letterWidth(letter: string): number {
	if ("mwMW".includes(letter)) {
		return 1.1;
	}
	if ("ijlI".includes(letter)) {
		return 0.3;
	}
	return "frt".includes(letter) ? 0.45 : 0.7;
}

const wordWidth = (word: string): number =>
	[...word].reduce((sum, letter) => sum + letterWidth(letter), 0);

/**
 * Section title: a thread title's size, but 64px when a word is wider than the
 * text's `width` ("Leaderboards", or "Weapondex" beside a stage, #5404), so it
 * does not break inside the word.
 */
export function sectionTitleStep(title: string, width: number): TextStep {
	const { size } = threadTitleStep(title);
	const long = title.split(" ").some((word) => wordWidth(word) * size > width);
	return { lines: 3, size: long ? Math.min(size, 64) : size };
}

/** Server name: 108px up to 6 characters, 76px up to 12, 54px on two lines beyond. */
export const serverNameStep = (name: string): TextStep =>
	stepFor(name, [
		[6, 108, 1],
		[12, 76, 2],
		[Number.POSITIVE_INFINITY, 54, 2],
	]);

/** Share of the player fill bar, 0 to 1 (0 when the server reports no slots). */
export function fillShare(players: number, slots: number): number {
	if (!(slots > 0 && players > 0)) {
		return 0;
	}
	return Math.min(1, players / slots);
}

const hex = (n: number) =>
	Math.round(Math.min(255, Math.max(0, n)))
		.toString(16)
		.padStart(2, "0");

const toHex = ([r, g, b]: readonly number[]) =>
	`#${hex(r ?? 0)}${hex(g ?? 0)}${hex(b ?? 0)}`;

function toHsl([r = 0, g = 0, b = 0]: readonly number[]): [
	number,
	number,
	number,
] {
	const [rr, gg, bb] = [r / 255, g / 255, b / 255];
	const max = Math.max(rr, gg, bb);
	const min = Math.min(rr, gg, bb);
	const l = (max + min) / 2;
	if (max === min) {
		return [0, 0, l];
	}
	const d = max - min;
	const s = d / (1 - Math.abs(2 * l - 1));
	let h: number;
	if (max === rr) {
		h = ((gg - bb) / d + 6) % 6;
	} else if (max === gg) {
		h = (bb - rr) / d + 2;
	} else {
		h = (rr - gg) / d + 4;
	}
	return [h * 60, s, l];
}

function fromHsl(h: number, s: number, l: number): number[] {
	const c = (1 - Math.abs(2 * l - 1)) * s;
	const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
	const m = l - c / 2;
	const sector = Math.floor(h / 60) % 6;
	const table: readonly (readonly [number, number, number])[] = [
		[c, x, 0],
		[x, c, 0],
		[0, c, x],
		[0, x, c],
		[x, 0, c],
		[c, 0, x],
	];
	const [r, g, b] = table[sector] ?? [0, 0, 0];
	return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

/** The three stops of the item panel: the quality colour lightened 20 points, itself, darkened 55% toward ink. */
export function qualityFill(color: string): {
	edge: string;
	middle: string;
	mid: string;
} {
	const rgb = channels(color);
	const [h, s, l] = toHsl(rgb);
	const ink = [17, 25, 33];
	return {
		edge: toHex(rgb.map((v, i) => v * 0.45 + (ink[i] ?? 0) * 0.55)),
		mid: toHex(rgb),
		middle: toHex(fromHsl(h, s, Math.min(1, l + 0.2))),
	};
}

/** True when ink, not white, reads on `color` (WCAG relative luminance over 0.4). */
export function isLight(color: string): boolean {
	const [r, g, b] = channels(color).map((v) => {
		const c = v / 255;
		return c <= 0.039_28 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0) > 0.4;
}

/**
 * The line of a CSS `linear-gradient(<angle>deg, ...)` over a `width` x
 * `height` box, as SVG x1/y1/x2/y2, so an SVG shape can repeat a CSS
 * background exactly.
 */
export function gradientLine(
	angle: number,
	width: number,
	height: number
): { x1: number; x2: number; y1: number; y2: number } {
	const rad = (angle * Math.PI) / 180;
	const dx = Math.sin(rad);
	const dy = -Math.cos(rad);
	const half = (Math.abs(width * dx) + Math.abs(height * dy)) / 2;
	const round = (n: number) => Math.round(n * 100) / 100;
	return {
		x1: round(width / 2 - dx * half),
		x2: round(width / 2 + dx * half),
		y1: round(height / 2 - dy * half),
		y2: round(height / 2 + dy * half),
	};
}

/** How far the picture panel leans: its left edge is 80px further right at the top than at the bottom. */
export const PANEL_LEAN = 80;

/** Left edge of a picture panel `width` wide, on the card. */
export const panelLeft = (width: number): number => OG_SIZE.width - width;

/** True when cover-fitting a `width` x `height` picture into `box` enlarges it past `box.maxUpscale`. */
export function tooSmall(
	width: number | undefined,
	height: number | undefined,
	box: { height: number; maxUpscale?: number; width: number }
): boolean {
	if (box.maxUpscale === undefined) {
		return false;
	}
	if (!(width && height)) {
		return true;
	}
	return Math.max(box.width / width, box.height / height) > box.maxUpscale;
}

/** Where a `width` x `height` picture lands when it is fitted whole inside `box`. */
export function insideBox(
	width: number,
	height: number,
	box: { height: number; width: number }
): { height: number; left: number; top: number; width: number } {
	const scale = Math.min(box.width / width, box.height / height);
	const w = Math.round(width * scale);
	const h = Math.round(height * scale);
	return {
		height: h,
		left: Math.floor((box.width - w) / 2),
		top: Math.floor((box.height - h) / 2),
		width: w,
	};
}
