import { describe, expect, test } from "bun:test";

import { bubbleLines } from "./bubble-art";
import { effectItemOf } from "./effect-art";

describe("effectItemOf", () => {
	test("reads a text item's colour and text", () => {
		const effect = effectItemOf({ fn: "#FFD700|»", type: "Prefix Divider" });
		expect(effect?.spec.type).toBe("Prefix Divider");
		expect(effect?.color).toBe("#FFD700");
		expect(effect?.text).toBe("»");
	});

	test("a Limited type is its base type", () => {
		const effect = effectItemOf({
			fn: "#FFFFFF|Merry Smissmas!",
			type: "Limited Chat Bubble",
		});
		expect(effect?.spec.kind).toBe("phrase");
	});

	test("a blank item has an empty text", () => {
		expect(effectItemOf({ fn: "#4BDEFF|", type: "Hud Title" })?.text).toBe("");
	});

	test("other items and broken functions draw nothing special", () => {
		expect(effectItemOf({ fn: "Chest", type: "Chest" })).toBeNull();
		expect(effectItemOf({ fn: "#123456|gg", type: "Chat Bubble" })).toBeNull();
		expect(effectItemOf({ fn: null, type: "Hud Title" })).toBeNull();
	});
});

describe("bubbleLines", () => {
	test("wraps at word breaks and keeps three lines at most", () => {
		expect(bubbleLines("gg")).toEqual(["gg"]);
		expect(bubbleLines("Need a Medic here")).toEqual(["Need a Medic", "here"]);
		const long = bubbleLines("one two three four five six seven eight nine");
		expect(long).toHaveLength(3);
		expect(long[2]?.endsWith("…")).toBe(true);
	});
});
