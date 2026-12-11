/**
 * The name tag editor's model: the text as the player types it and one
 * colour per character (null = the tag's own colour). Colours are applied
 * to a selection of the text; the `#rrggbb` codes the game reads are
 * written from this model, never typed. Pure functions.
 */
import type { TagSegment } from "@hype/contracts/workshop-tags";
import {
	decodeTagText,
	encodeTagText,
	hex6,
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
