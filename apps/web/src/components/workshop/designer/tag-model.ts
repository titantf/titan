/**
 * The name tag editor's model: the text as the player types it and one
 * colour per character (null = the tag's own colour). Colours are applied
 * to a selection of the text; the `#rrggbb` codes the game reads are
 * written from this model, never typed. Pure functions.
 */
import { mixTitleColours } from "@hype/contracts/title-gradient";
import {
	decodeTagText,
	encodeTagText,
	hex6,
	TAG_MAX_BYTES,
	type TagSegment,
	tagByteLength,
} from "@hype/contracts/workshop-tags";

/** One entry per character of the text: a 6 digit hex, or null for the tag's colour. */
export type CharColors = (string | null)[];

/**
 * Carry the colours through an edit of the text. What was typed or pasted
 * takes the colour of the character before it (or after it, at the start),
 * the way a word processor does.
 */
export function applyTextEdit(
	oldText: string,
	colors: CharColors,
	newText: string
): CharColors {
	let prefix = 0;
	const shortest = Math.min(oldText.length, newText.length);
	while (prefix < shortest && oldText[prefix] === newText[prefix]) {
		prefix += 1;
	}
	let suffix = 0;
	while (
		suffix < shortest - prefix &&
		oldText.at(-1 - suffix) === newText.at(-1 - suffix)
	) {
		suffix += 1;
	}
	const inserted = newText.length - prefix - suffix;
	const neighbour =
		prefix > 0 ? colors[prefix - 1] : colors[oldText.length - suffix];
	const inherit = neighbour ?? null;
	return [
		...colors.slice(0, prefix),
		...new Array<string | null>(Math.max(0, inserted)).fill(inherit),
		...colors.slice(oldText.length - suffix, oldText.length),
	];
}

/** Colour the characters `start`..`end` (null puts the tag's colour back). */
export function colorRange(
	colors: CharColors,
	start: number,
	end: number,
	color: string | null
): CharColors {
	const from = Math.max(0, Math.min(start, end));
	const to = Math.min(colors.length, Math.max(start, end));
	const value = color ? hex6(color) : null;
	return colors.map((existing, i) => (i >= from && i < to ? value : existing));
}

/** Runs of one colour, in order. `base` is the tag's own colour. */
export function toSegments(
	text: string,
	colors: CharColors,
	base: string
): TagSegment[] {
	const fallback = hex6(base) ?? "ffffff";
	const out: TagSegment[] = [];
	for (let i = 0; i < text.length; i += 1) {
		const color = colors[i] ?? fallback;
		const last = out.at(-1);
		if (last && last.color === color) {
			last.text += text[i];
		} else {
			out.push({ color, text: text[i] ?? "" });
		}
	}
	return out;
}

/** The tag text with its colour codes, as the game stores it. */
export const encodeTag = (
	text: string,
	colors: CharColors,
	base: string
): string => encodeTagText(toSegments(text, colors, base), base);

/** Stored tag text → the editor's model. */
export function decodeTag(
	encoded: string,
	base: string
): { colors: CharColors; text: string } {
	const fallback = hex6(base) ?? "ffffff";
	const colors: CharColors = [];
	let text = "";
	for (const segment of decodeTagText(encoded, fallback)) {
		text += segment.text;
		const color = segment.color === fallback ? null : segment.color;
		colors.push(...Array.from({ length: segment.text.length }, () => color));
	}
	return { colors, text };
}

/**
 * `count` colours from the first pick to the last, through the ones between,
 * mixed in OKLab like the title gradients (#1343). One pick (or count 1)
 * gives the first pick.
 */
export function tagGradientStops(
	picks: readonly string[],
	count: number
): string[] {
	const colours = picks
		.map((pick) => hex6(pick))
		.filter((hex): hex is string => hex !== null);
	const n = Math.max(0, Math.floor(count));
	const [first] = colours;
	if (!first || n === 0) {
		return [];
	}
	if (colours.length === 1 || n === 1) {
		return Array.from({ length: n }, () => first);
	}
	const last = colours.length - 1;
	return Array.from({ length: n }, (_, i) => {
		const pos = (i / (n - 1)) * last;
		const index = Math.min(last - 1, Math.floor(pos));
		const from = colours[index] as string;
		const to = colours[index + 1] as string;
		const part = pos - index;
		if (part <= 0 || part >= 1) {
			// The picks themselves, exactly as picked.
			return part <= 0 ? from : to;
		}
		return mixTitleColours(from, to, part).toLowerCase();
	});
}

/** A gradient laid over the tag's letters, as the game can store it. */
export interface TagGradient {
	/** The tag's own colour: the gradient's first step when it covers the whole tag. */
	base: string;
	colors: CharColors;
	/** How many letters it covers. */
	letters: number;
	/** Colour steps that fit the game's 63 bytes (1 = one solid colour). */
	steps: number;
}

const SPACE = /\s/u;

/** The characters `start`..`end` a gradient covers: all of them when equal. */
function gradientRange(input: { end: number; start: number; text: string }) {
	const { text } = input;
	const whole = input.start === input.end;
	const from = whole ? 0 : Math.max(0, Math.min(input.start, input.end));
	const to = whole
		? text.length
		: Math.min(text.length, Math.max(input.start, input.end));
	return { from, to, whole };
}

/**
 * Where the letters start in `from`..`to`: every character but spaces. An
 * emoji is one letter, however many signs it is built from (#4237).
 */
function letterIndexes(text: string, from: number, to: number): number[] {
	const characters = new Intl.Segmenter(undefined, {
		granularity: "grapheme",
	}).segment(text.slice(from, to));
	return [...characters]
		.filter(({ segment }) => !SPACE.test(segment))
		.map(({ index }) => from + index);
}

/**
 * `colors` with `steps` stops shared evenly by the letters in `from`..`to`,
 * left to right; a space and the rest of an emoji keep the colour before it.
 */
function spreadStops(input: {
	colors: CharColors;
	from: number;
	letters: readonly number[];
	steps: number;
	stops: readonly string[];
	to: number;
}): CharColors {
	const { letters, steps, stops } = input;
	const next = [...input.colors];
	let current: string | null = null;
	for (let i = input.from; i < input.to; i += 1) {
		const letter = letters.indexOf(i);
		if (letter >= 0) {
			current = stops[Math.floor((letter * steps) / letters.length)] as string;
		}
		next[i] = current ?? (stops[0] as string);
	}
	return next;
}

/**
 * Lay a gradient through `picks` over the characters `start`..`end` (the
 * whole tag when they are equal): as many colour steps as the game's byte
 * limit leaves room for, up to one per letter. Letters share a step evenly
 * from left to right; spaces keep the colour before them, so they cost no
 * code. Covering the whole tag makes the first step the tag's own colour,
 * which needs no code either. Null when not even one colour fits.
 */
export function applyTagGradient(input: {
	base: string;
	colors: CharColors;
	end: number;
	picks: readonly string[];
	start: number;
	text: string;
}): TagGradient | null {
	const { colors, picks, text } = input;
	const { from, to, whole } = gradientRange(input);
	const letters = letterIndexes(text, from, to);
	if (letters.length === 0 || tagGradientStops(picks, 1).length === 0) {
		return null;
	}
	for (let steps = letters.length; steps >= 1; steps -= 1) {
		const stops = tagGradientStops(picks, steps);
		const next = spreadStops({ colors, from, letters, steps, stops, to });
		const base = whole ? (stops[0] as string) : input.base;
		const laid = whole ? next.map((c) => (c === base ? null : c)) : next;
		if (tagByteLength(encodeTag(text, laid, base)) <= TAG_MAX_BYTES) {
			return { base, colors: laid, letters: letters.length, steps };
		}
	}
	return null;
}

/** How many colour changes the tag has (each costs 7 bytes of the limit). */
export const colorChanges = (
	text: string,
	colors: CharColors,
	base: string
): number => {
	const fallback = hex6(base) ?? "ffffff";
	let current = fallback;
	let changes = 0;
	for (let i = 0; i < text.length; i += 1) {
		const color = colors[i] ?? fallback;
		if (color !== current) {
			changes += 1;
			current = color;
		}
	}
	return changes;
};
