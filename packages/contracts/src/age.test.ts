import { describe, expect, test } from "bun:test";

import {
	type AgeAnswer,
	type AgeBracket,
	type InGameAgeAnswer,
	isAdult,
	isAgeConfirmed,
	isMinor,
	MINOR_IN_GAME,
	nextAgeBracket,
	nextInGameAgeBracket,
	storedAgeBracket,
} from "./age";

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

describe("the in-game 18+ question", () => {
	const inGame = (answer: InGameAgeAnswer) =>
		[...FROM, MINOR_IN_GAME].map((b) =>
			nextInGameAgeBracket(storedAgeBracket(b), answer)
		);

	test("one answer, then final", () => {
		// From: null, under16, 16plus, under18, 18plus, minor.
		expect(inGame("18plus")).toEqual([
			"18plus",
			null,
			"18plus",
			null,
			"18plus",
			null,
		]);
		expect(inGame("under18")).toEqual([
			MINOR_IN_GAME,
			"under16",
			"under18",
			"under18",
			null,
			MINOR_IN_GAME,
		]);
	});

	test("under 18 said in game still gets the 16+ question, and never 18+", () => {
		expect(isAgeConfirmed(MINOR_IN_GAME)).toBe(false);
		expect(isMinor(MINOR_IN_GAME)).toBe(true);
		expect(isAdult(MINOR_IN_GAME)).toBe(false);
		expect(nextAgeBracket(MINOR_IN_GAME, "16plus")).toBe("under18");
		expect(nextAgeBracket(MINOR_IN_GAME, "under16")).toBe("under16");
		expect(nextAgeBracket(MINOR_IN_GAME, "18plus")).toBeNull();
	});
});
