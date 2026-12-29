/** Measures of the detail share card (detail-card.tsx). Pure, bun-tested. */
import { stepFor, type TextStep } from "./layout";

/** Width of the picture panel and of the text column beside it. */
export const DETAIL_PANEL = 560;
export const DETAIL_TEXT = 550;

/** The text column between the lockup and the facts (or the card's foot). */
const ROOM = { facts: 330, noFacts: 410 } as const;
export const PERSON_ROOM = 84;
export const TITLE_GAP = 18;
export const TITLE_LINE = 1.05;
/** A line under a title, and a text that stands alone (a post without a title). */
export const LINE = { height: 1.35, size: 28 } as const;
export const QUOTE = { height: 1.25, size: 40 } as const;
const MAX_LINES = 6;

/** How wide the characters of the title face are, as a share of its size. */
const WIDTHS: readonly (readonly [string, number])[] = [
	[" '", 0.2],
	["!,.:;", 0.25],
	["ijlI*|", 0.3],
	["f()-[]", 0.4],
	['1rtJ"{}', 0.45],
	["/\\_", 0.5],
	["szL?", 0.6],
	["BPS#", 0.75],
	["0DRUY&", 0.8],
	["ACGHKNOVX", 0.85],
	["wQ", 0.9],
	["@", 0.95],
	["M%m", 1.1],
	["W", 1.15],
];
const CHAR_WIDTH = new Map(
	WIDTHS.flatMap(([chars, width]) =>
		[...chars].map((char) => [char, width] as const)
	)
);
/** Most small letters and digits. */
const COMMON_WIDTH = 0.7;
/** Chinese, Japanese and Korean letters and emoji fill a square. */
const SQUARE =
	/[\p{scx=Hani}\p{scx=Hang}\p{scx=Kana}\p{Extended_Pictographic}]/u;

/** About how wide `text` is in the title face at `size` pixels. */
export function textWidth(text: string, size: number): number {
	let width = 0;
	for (const char of text) {
		width += CHAR_WIDTH.get(char) ?? (SQUARE.test(char) ? 1.1 : COMMON_WIDTH);
	}
	return width * size;
}

/** The type tag of a card (frame.tsx): capitals at 17px with a gap after each. */
const TAG = { gap: 1.36, room: 365, size: 17 } as const;

/** True when the tag ends before the picture. */
export const tagFits = (kind: string): boolean =>
	textWidth(kind.toUpperCase(), TAG.size) + [...kind].length * TAG.gap <=
	TAG.room;

const TITLE_STEPS = [
	[16, 72, 2],
	[34, 56, 3],
	[Number.POSITIVE_INFINITY, 44, 3],
] as const;
/** For a title that even the smallest step above would cut. */
const LONG_TITLE: TextStep = { lines: 4, size: 36 };

/**
 * Title: 72px up to 16 characters, 56px up to 34, 44px beyond, and a size
 * smaller while a word or a line of it would be cut.
 */
export function detailTitleStep(title: string): TextStep {
	const { size } = stepFor(title, TITLE_STEPS);
	const words = title.split(" ");
	const hit = TITLE_STEPS.find(
		([, step, lines]) =>
			step <= size &&
			words.every((word) => textWidth(word, step) <= DETAIL_TEXT) &&
			wrappedLines(title, step) <= lines
	);
	return hit ? { lines: hit[2], size: hit[1] } : LONG_TITLE;
}

/** Lines `text` takes in the title face, word by word like the card itself. */
export function wrappedLines(
	text: string,
	size: number,
	column: number = DETAIL_TEXT
): number {
	const space = textWidth(" ", size);
	let lines = 1;
	let at = 0;
	for (const word of text.split(" ")) {
		const width = textWidth(word, size);
		if (at > 0 && at + space + width > column) {
			lines += 1;
			at = 0;
		}
		at += (at > 0 ? space : 0) + width;
		// A word wider than the column goes on in the next line.
		while (at > column) {
			lines += 1;
			at -= column;
		}
	}
	return lines;
}

/** Each step's lines stay under 240px, the room between the date and the foot. */
const EVENT_STEPS = [
	[22, 72, 3],
	[44, 56, 4],
	[Number.POSITIVE_INFINITY, 46, 5],
] as const;

/**
 * Title of an event card (event-card.tsx): 72px up to 22 characters, 56px up
 * to 44, 46px beyond, and a size smaller while a word or a line would be cut.
 */
export function eventTitleStep(title: string, column: number): TextStep {
	const { size } = stepFor(title, EVENT_STEPS);
	const fits = ([, step, lines]: (typeof EVENT_STEPS)[number]) =>
		title.split(" ").every((word) => textWidth(word, step) <= column) &&
		wrappedLines(title, step, column) <= lines;
	const hit =
		EVENT_STEPS.find((step) => step[1] <= size && fits(step)) ?? EVENT_STEPS[2];
	return { lines: hit[2], size: hit[1] };
}

/** Lines the title will take, to place the text under it. */
const titleLines = (title: string, step: TextStep): number =>
	Math.min(step.lines, wrappedLines(title, step.size));

export interface DetailFact {
	label: string;
	value: string;
}

const FACTS_MAX = 3;
export const FACTS_GAP = 40;
export const FACT_LABEL = 22;
/** An average character of the text face, as a share of its size. */
const LABEL_CHAR = 0.55;
const FACT_SIZES = [38, 32, 28] as const;

const factsWidth = (facts: readonly DetailFact[], size: number): number =>
	facts.reduce(
		(sum, { label, value }) =>
			sum +
			Math.max(
				textWidth(value, size),
				[...label].length * FACT_LABEL * LABEL_CHAR
			),
		(facts.length - 1) * FACTS_GAP
	);

/**
 * Up to three figures and the size that puts them in one row: 38px, then 32
 * and 28; when they are still too wide the last one is left out.
 */
export function fitFacts(facts: readonly DetailFact[]): {
	facts: DetailFact[];
	size: number;
} {
	const shown = facts.slice(0, FACTS_MAX);
	while (shown.length > 1) {
		const size = FACT_SIZES.find(
			(one) => factsWidth(shown, one) <= DETAIL_TEXT
		);
		if (size) {
			return { facts: shown, size };
		}
		shown.pop();
	}
	const size =
		FACT_SIZES.find((one) => factsWidth(shown, one) <= DETAIL_TEXT) ??
		FACT_SIZES[2];
	return { facts: shown, size };
}

/** How many lines the text may take before it would reach the facts. */
export function textLines({
	facts,
	person,
	title,
}: {
	facts: boolean;
	person: boolean;
	title: string;
}): number {
	let room = facts ? ROOM.facts : ROOM.noFacts;
	if (person) {
		room -= PERSON_ROOM;
	}
	if (title) {
		const step = detailTitleStep(title);
		room -= titleLines(title, step) * step.size * TITLE_LINE + TITLE_GAP;
	}
	const { height, size } = title ? LINE : QUOTE;
	return Math.min(MAX_LINES, Math.max(1, Math.floor(room / (size * height))));
}

/** The picture grid of `count` items: columns and the size of a tile. */
export function itemGrid(count: number): { columns: number; tile: number } {
	if (count <= 1) {
		return { columns: 1, tile: 380 };
	}
	return count <= 4 ? { columns: 2, tile: 206 } : { columns: 3, tile: 138 };
}

/** One item large and up to three in a column beside it, as high as it. */
export const LEAD_TILES = {
	beside: 3,
	gap: 16,
	large: 330,
	small: 99,
} as const;

/** Most pictures the grid holds. */
export const GRID_MAX = 9;
