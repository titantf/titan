// Item descriptions of several lines (#1257): every way a line break was
// stored comes out as one real `\n`, so the shop, the Discord bot and the
// game sync all get the same lines.
import { describe, expect, test } from "bun:test";

import { cleanDescription } from "../inventory/catalog";
import { cleanItemDescription } from "./items";

const THREE = "Line one\nLine two\nLine three";

describe("cleanItemDescription", () => {
	test("real line breaks stay as they are", () => {
		expect(cleanItemDescription(THREE)).toBe(THREE);
	});

	test("escaped legacy breaks become real ones", () => {
		expect(cleanItemDescription("Line one\\nLine two\\r\\nLine three")).toBe(
			THREE
		);
	});

	test("Windows and old Mac breaks become one \\n", () => {
		expect(cleanItemDescription("Line one\r\nLine two\rLine three")).toBe(
			THREE
		);
		expect(cleanItemDescription("A\r\n\r\nB")).toBe("A\n\nB");
	});

	test("nothing becomes an empty string", () => {
		expect(cleanItemDescription(null)).toBe("");
	});

	test("the old filler is no text, in the shop and in the inventory (#2279)", () => {
		for (const clean of [cleanItemDescription, cleanDescription]) {
			expect(clean("No description.")).toBe("");
			expect(clean(" no description ")).toBe("");
			expect(clean("No description. Yet it glows.")).toBe(
				"No description. Yet it glows."
			);
		}
	});
});
