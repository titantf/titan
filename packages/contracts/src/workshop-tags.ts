/**
 * Name tags of the Item Designer: the limit the game puts on a tag, and the
 * `#rrggbb` codes that switch its colour mid-text. A tag is the store item's
 * name after "Name Tag: "; a `*` anywhere in it puts the tag after the
 * player's name (`titan-chat/cache.sp`). Imports only ./colour-codes (also
 * import free), the one parser of the codes.
 */

import { splitColourCodes, stripColourCodes } from "./colour-codes";

/**
 * Longest tag text in UTF-8 bytes, colour codes included (7 bytes each):
 * titan-chat keeps the tag in `char nameTag[64]` (`titan-chat/globals.sp`),
 * 63 bytes and the terminator. The whole store item name ("Name Tag: *" and
 * the text) then fits its 96 byte read buffer (`titan-chat/cache.sp`).
 */
export const TAG_MAX_BYTES = 63;
/** Bytes one colour change costs (`#RRGGBB`). */
export const TAG_COLOR_BYTES = 7;
export const TAG_ITEM_PREFIX = "Name Tag: ";
/** Marks a tag shown after the name. The game strips every `*` from the text. */
export const TAG_AFTER_NAME_MARK = "*";

const HEX6 = /^[0-9a-f]{6}$/u;
// `*` and `#` have a meaning in a tag's name; control characters are colour
// bytes in TF2 chat and are stripped by the game.
const TAG_FORBIDDEN = /[*#\p{Cc}]/u;

/** `"#FF00aa"`, `"ff00aa"` → `"ff00aa"`; anything else → null. */
export function hex6(raw: string | null | undefined): string | null {
	const value = (raw ?? "").trim().replace("#", "").toLowerCase();
	return HEX6.test(value) ? value : null;
}

/** A run of tag text in one colour (6 hex digits, lower case). */
export interface TagSegment {
	color: string;
	text: string;
}

/** Tag text with `#rrggbb` codes → coloured runs. `baseColor` colours the start. */
export function decodeTagText(
	encoded: string,
	baseColor: string
): TagSegment[] {
	return splitColourCodes(encoded, hex6(baseColor) ?? "ffffff");
}

/**
 * Coloured runs → tag text with a `#rrggbb` code wherever the colour
 * changes. Text in `baseColor` at the start needs no code (the game colours
 * the tag with the item's function first).
 */
export function encodeTagText(
	segments: readonly TagSegment[],
	baseColor: string
): string {
	let current = hex6(baseColor) ?? "ffffff";
	let out = "";
	for (const segment of segments) {
		if (!segment.text) {
			continue;
		}
		const color = hex6(segment.color) ?? current;
		if (color !== current) {
			out += `#${color}`;
			current = color;
		}
		out += segment.text;
	}
	return out;
}

/** The tag as a player reads it: no colour codes. */
export const tagPlainText = (encoded: string): string =>
	stripColourCodes(encoded);

/** UTF-8 bytes of the tag text, colour codes included. */
export const tagByteLength = (encoded: string): number =>
	new TextEncoder().encode(encoded).length;

export type TagProblem = "empty" | "too-long" | "bad-character";

/** Why the game would not show this tag as designed, or null when it is fine. */
export function tagProblem(encoded: string): TagProblem | null {
	const plain = tagPlainText(encoded);
	if (!plain.trim()) {
		return "empty";
	}
	if (TAG_FORBIDDEN.test(plain)) {
		return "bad-character";
	}
	if (tagByteLength(encoded) > TAG_MAX_BYTES) {
		return "too-long";
	}
	return null;
}

export const TAG_PROBLEM_TEXT: Record<TagProblem, string> = {
	"bad-character": "A tag cannot contain * or #.",
	empty: "Type the tag's text.",
	"too-long": `The tag is too long for the game (${TAG_MAX_BYTES} bytes with its colour changes).`,
};

/** The workshop `itemName` of a tag: its text, with the mark when it goes after the name. */
export const tagItemName = (encoded: string, afterName: boolean): string =>
	`${afterName ? TAG_AFTER_NAME_MARK : ""}${encoded}`;

/** A stored tag `itemName` → its text and where it goes. */
export function parseTagItemName(itemName: string): {
	afterName: boolean;
	text: string;
} {
	const bare = itemName.startsWith(TAG_ITEM_PREFIX)
		? itemName.slice(TAG_ITEM_PREFIX.length)
		: itemName;
	return {
		afterName: bare.includes(TAG_AFTER_NAME_MARK),
		text: bare.replaceAll(TAG_AFTER_NAME_MARK, ""),
	};
}
