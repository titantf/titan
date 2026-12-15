import { describe, expect, test } from "bun:test";

import { levelsFromResponse } from "./player-levels-model";

describe("levelsFromResponse", () => {
	test("a private profile seen by someone else: the career level alone", () => {
		expect(
			levelsFromResponse({
				battlepass: null,
				cards: null,
				career: 42,
				items: null,
				season: null,
			})
		).toEqual([{ kind: "career", level: 42 }]);
	});

	test("every level, in the order career, season, pass, items, cards", () => {
		expect(
			levelsFromResponse({
				battlepass: 17,
				cards: { complete: false, level: 3 },
				career: 120,
				items: { complete: true, level: 25 },
				season: 9,
			})
		).toEqual([
			{ kind: "career", level: 120 },
			{ kind: "season", level: 9 },
			{ kind: "pass", level: 17 },
			{ complete: true, kind: "items", level: 25 },
			{ complete: false, kind: "cards", level: 3 },
		]);
	});

	test("no season chip below level 1", () => {
		const kinds = levelsFromResponse({
			battlepass: null,
			cards: null,
			career: 1,
			items: null,
			season: 0,
		}).map((l) => l.kind);
		expect(kinds).toEqual(["career"]);
	});
});
