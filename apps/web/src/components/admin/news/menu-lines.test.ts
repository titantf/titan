/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { menuLines, overflowWarning } from "./menu-lines";

describe("in-game menu preview", () => {
	test("one menu line per typed line; short lines are shown whole", () => {
		const lines = menuLines("Double XP all weekend.\n\nSee you there!");
		expect(lines).toEqual([
			{ cut: "", number: 1, shown: "Double XP all weekend." },
			{ cut: "", number: 2, shown: "" },
			{ cut: "", number: 3, shown: "See you there!" },
		]);
		expect(overflowWarning(lines)).toBeNull();
	});

	test("a line past the menu width is split into what shows and what is cut", () => {
		const long = `${"a".repeat(40)}${"b".repeat(5)}`;
		const [line] = menuLines(long);
		expect(line?.shown).toBe("a".repeat(40));
		expect(line?.cut).toBe("bbbbb");
		// Exactly the width still fits.
		expect(menuLines("a".repeat(40))[0]?.cut).toBe("");
	});

	test("Windows line breaks count as one break; emoji are not split", () => {
		expect(menuLines("one\r\ntwo").map((l) => l.shown)).toEqual(["one", "two"]);
		const [line] = menuLines(`${"a".repeat(39)}🎉!`);
		expect(line?.shown).toBe(`${"a".repeat(39)}🎉`);
		expect(line?.cut).toBe("!");
	});

	test("the warning names the lines in plain words", () => {
		const long = "x".repeat(41);
		expect(overflowWarning(menuLines(`short\n${long}`))).toBe(
			"Line 2 is longer than the menu shows (about 40 characters). The marked end may be cut off in game. Add a line break earlier."
		);
		expect(overflowWarning(menuLines(`${long}\nshort\n${long}\n${long}`))).toBe(
			"Lines 1, 3 and 4 are longer than the menu shows (about 40 characters). The marked end may be cut off in game. Add a line break earlier."
		);
		expect(overflowWarning(menuLines(`${long}\n${long}`))).toContain(
			"Lines 1 and 2 are"
		);
	});

	test("the width can be set", () => {
		expect(menuLines("abcdef", 4)[0]).toEqual({
			cut: "ef",
			number: 1,
			shown: "abcd",
		});
	});
});
