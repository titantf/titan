// The numbers of the profile's Statistics tab. No database.
import { describe, expect, test } from "bun:test";

import { buildStats } from "./profile-career";
import type { ProfileDocLean } from "./profiles";

const season2 = (stats: Record<string, number>) =>
	buildStats({ stats } as unknown as ProfileDocLean, null, 0).dodgeball.s2;

describe("Dodgeball season 2", () => {
	test("the start rating of a player who never played is no rating", () => {
		expect(season2({ shDodgeballS2: 0, srDodgeballS2: 1600 })).toEqual({
			rating: 0,
			seasonHigh: 0,
			topSpeed: 0,
		});
	});

	test("a rating from play stays, also exactly the start rating", () => {
		expect(season2({ shDodgeballS2: 1712, srDodgeballS2: 1600 }).rating).toBe(
			1600
		);
		expect(season2({ shDodgeballS2: 0, srDodgeballS2: 1592 }).rating).toBe(
			1592
		);
	});
});
