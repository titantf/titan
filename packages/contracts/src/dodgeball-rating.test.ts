import { describe, expect, test } from "bun:test";

import { playedDodgeballS2 } from "./dodgeball-rating";

describe("playedDodgeballS2", () => {
	test("the start rating without a season high is no result", () => {
		expect(playedDodgeballS2(1600, 0)).toBe(false);
	});

	test("back on exactly the start rating is a result", () => {
		expect(playedDodgeballS2(1600, 1712)).toBe(true);
	});

	test("a player who only lost has no season high, but a result", () => {
		expect(playedDodgeballS2(1592, 0)).toBe(true);
	});
});
