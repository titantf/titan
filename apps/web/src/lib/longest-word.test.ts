/// <reference types="bun" />
import { expect, test } from "bun:test";

import { longestWord } from "./longest-word";

test("counts the letters of the longest word", () => {
	expect(longestWord("Rottenburg")).toBe(10);
	expect(longestWord("Machine Attacks Episode 15")).toBe(7);
	expect(longestWord("")).toBe(1);
});
