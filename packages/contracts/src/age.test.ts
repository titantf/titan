import { describe, expect, test } from "bun:test";

import { type AgeAnswer, type AgeBracket, nextAgeBracket } from "./age";

const FROM: (AgeBracket | null)[] = [
	null,
	"under16",
	"16plus",
	"under18",
	"18plus",
];

const row = (answer: AgeAnswer) => FROM.map((b) => nextAgeBracket(b, answer));

describe("nextAgeBracket", () => {
	test("answers move one way and are final", () => {
		// From: null, under16, 16plus, under18, 18plus.
		expect(row("16plus")).toEqual([
			"16plus",
			null,
			"16plus",
			"under18",
			"18plus",
		]);
		expect(row("under16")).toEqual(["under16", "under16", null, null, null]);
		expect(row("18plus")).toEqual(["18plus", null, "18plus", null, "18plus"]);
		expect(row("under18")).toEqual([null, null, "under18", "under18", null]);
	});
});
