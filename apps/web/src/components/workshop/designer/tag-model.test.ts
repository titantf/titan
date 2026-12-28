/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { TAG_MAX_BYTES, tagByteLength } from "@hype/contracts/workshop-tags";

import {
	applyTagGradient,
	applyTextEdit,
	colorChanges,
	colorRange,
	decodeTag,
	encodeTag,
	tagGradientStops,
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

describe("name tag gradients (#1343)", () => {
	const BLUE = "0000ff";
	const picks = ["#FF0000", "#0000ff"];

	test("stops run from the first pick to the last", () => {
		const stops = tagGradientStops(picks, 5);
		expect(stops).toHaveLength(5);
		expect(stops[0]).toBe(RED);
		expect(stops[4]).toBe(BLUE);
		expect(new Set(stops).size).toBe(5);
		expect(tagGradientStops(["#00ff00"], 3)).toEqual([GREEN, GREEN, GREEN]);
		expect(tagGradientStops(["nope"], 3)).toEqual([]);
	});

	test("a short tag gets one colour per letter; the first is the tag's colour", () => {
		const laid = applyTagGradient({
			base: GREEN,
			colors: [null, null, null],
			end: 0,
			picks,
			start: 0,
			text: "Ace",
		});
		expect(laid?.steps).toBe(3);
		expect(laid?.base).toBe(RED);
		expect(laid?.colors[0]).toBeNull();
		expect(laid?.colors[2]).toBe(BLUE);
	});

	test("spaces keep the colour before them and cost no code", () => {
		const laid = applyTagGradient({
			base: GREEN,
			colors: [null, null, null],
			end: 0,
			picks,
			start: 0,
			text: "A B",
		});
		expect(laid && encodeTag("A B", laid.colors, laid.base)).toBe("A #0000ffB");
	});

	test("an emoji is one letter with one colour (#4237)", () => {
		for (const emoji of ["\u{1f600}", "\u{1f44d}\u{1f3fd}"]) {
			const text = `A${emoji}B`;
			const laid = applyTagGradient({
				base: GREEN,
				colors: new Array(text.length).fill(null),
				end: 0,
				picks,
				start: 0,
				text,
			});
			expect(laid?.letters).toBe(3);
			expect(laid?.steps).toBe(3);
			expect(laid && encodeTag(text, laid.colors, laid.base)).toContain(emoji);
		}
	});

	test("a long tag gets as many steps as the game's 63 bytes allow", () => {
		const text = "The Unkillable Knight";
		const laid = applyTagGradient({
			base: GREEN,
			colors: new Array(text.length).fill(null),
			end: 0,
			picks,
			start: 0,
			text,
		});
		// 21 letters and spaces + 6 codes of 7 bytes = 63.
		expect(laid?.steps).toBe(7);
		expect(
			tagByteLength(encodeTag(text, laid?.colors ?? [], laid?.base ?? ""))
		).toBeLessThanOrEqual(TAG_MAX_BYTES);
	});

	test("a selection is coloured on its own; the rest keeps its colours", () => {
		const laid = applyTagGradient({
			base: GREEN,
			colors: new Array(7).fill(null),
			end: 7,
			picks,
			start: 3,
			text: "HotShot",
		});
		expect(laid?.base).toBe(GREEN);
		expect(laid?.colors.slice(0, 3)).toEqual([null, null, null]);
		// Only the letters of the selection count.
		expect(laid?.letters).toBe(4);
		expect(laid?.steps).toBe(4);
		expect(laid?.colors[3]).toBe(RED);
		expect(laid?.colors[6]).toBe(BLUE);
	});

	test("nothing to colour gives null", () => {
		const input = { base: GREEN, colors: [], end: 0, start: 0, text: "" };
		expect(applyTagGradient({ ...input, picks })).toBeNull();
		expect(applyTagGradient({ ...input, picks: [], text: "Ace" })).toBeNull();
	});
});
