/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { titlesPoll } from "./query";
import { SAMPLE_TITLES } from "./titles-sample";

const MOVE = Date.parse("2026-12-31T00:00:00.000Z");
const page = {
	...SAMPLE_TITLES,
	daily: SAMPLE_TITLES.daily.map((card) => ({
		...card,
		state: "held" as const,
	})),
	movesAt: "2026-12-31T00:00:00.000Z",
	regions: [],
	weekMovesAt: "2027-01-04T00:00:00.000Z",
};

describe("titlesPoll", () => {
	test("rests until a move", () => {
		expect(titlesPoll(page, MOVE - 1)).toBe(false);
		expect(titlesPoll(undefined, MOVE)).toBe(false);
	});

	test("keeps asking while the answer is from before the move", () => {
		expect(titlesPoll(page, MOVE)).toBe(30_000);
		expect(
			titlesPoll({ ...page, movesAt: "2027-01-01T00:00:00.000Z" }, MOVE)
		).toBe(false);
	});

	test("asks again while a title is being decided", () => {
		const daily = page.daily.map((card) => ({
			...card,
			state: "pending" as const,
		}));
		expect(titlesPoll({ ...page, daily }, MOVE - 1)).toBe(30_000);
	});
});
