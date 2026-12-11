/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	applyTextEdit,
	colorChanges,
	colorRange,
	decodeTag,
	encodeTag,
	toSegments,
} from "./tag-model";

const RED = "ff0000";
const GREEN = "00ff00";

describe("name tag editor model", () => {
	test("colouring a selection writes the codes; nobody types them", () => {
		const text = "HotShot";
		let colors = applyTextEdit("", [], text);
		expect(colors).toEqual(new Array(7).fill(null));
		colors = colorRange(colors, 3, 7, GREEN);
		expect(encodeTag(text, colors, RED)).toBe("Hot#00ff00Shot");
		expect(colorChanges(text, colors, RED)).toBe(1);
		// A selection made backwards is the same range.
		expect(colorRange(new Array(7).fill(null), 7, 3, "#00FF00")).toEqual(
			colors
		);
		// Back to the tag's own colour.
		expect(encodeTag(text, colorRange(colors, 0, 7, null), RED)).toBe(text);
	});

	test("returning to the tag's colour mid-text costs a code too", () => {
		const text = "aXb";
		const colors = colorRange([null, null, null], 1, 2, GREEN);
		expect(encodeTag(text, colors, RED)).toBe("a#00ff00X#ff0000b");
		expect(colorChanges(text, colors, RED)).toBe(2);
		expect(toSegments(text, colors, RED)).toEqual([
			{ color: RED, text: "a" },
			{ color: GREEN, text: "X" },
			{ color: RED, text: "b" },
		]);
	});

	test("typing keeps every other character's colour", () => {
		const colors = colorRange(new Array(7).fill(null), 3, 7, GREEN);
		// Typed at the end of the green part: green.
		expect(applyTextEdit("HotShot", colors, "HotShots").at(-1)).toBe(GREEN);
		// Typed inside the plain part: plain, even right before the green part.
		const inside = applyTextEdit("HotShot", colors, "Hot-Shot");
		expect(inside).toEqual([
			null,
			null,
			null,
			null,
			GREEN,
			GREEN,
			GREEN,
			GREEN,
		]);
		// Typed at the very start: the colour of what follows.
		const allGreen = new Array(3).fill(GREEN);
		expect(applyTextEdit("abc", allGreen, "Xabc")[0]).toBe(GREEN);
		// Deleting from the middle.
		expect(applyTextEdit("HotShot", colors, "HoShot")).toEqual([
			null,
			null,
			GREEN,
			GREEN,
			GREEN,
			GREEN,
		]);
		// Replacing a selection with a paste.
		expect(applyTextEdit("HotShot", colors, "HotDog")).toEqual([
			null,
			null,
			null,
			null,
			null,
			null,
		]);
		// Clearing everything.
		expect(applyTextEdit("HotShot", colors, "")).toEqual([]);
	});

	test("stored tag text opens in the editor as it was made", () => {
		const { colors, text } = decodeTag("Hot#00FF00Shot#ff0000!", RED);
		expect(text).toBe("HotShot!");
		expect(colors).toEqual([
			null,
			null,
			null,
			GREEN,
			GREEN,
			GREEN,
			GREEN,
			null,
		]);
		expect(encodeTag(text, colors, RED)).toBe("Hot#00ff00Shot#ff0000!");
	});
});
