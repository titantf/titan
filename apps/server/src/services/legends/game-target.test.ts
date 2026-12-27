// The rotation the game plugin reads for its chat (#871): target, defeated
// mark, the next turn and today's turns, in unix seconds.
//
// Run: bun test src/services/legends/game-target.test.ts
import { describe, expect, test } from "bun:test";

import { gameTarget } from "./game-target";

const ENDS = new Date("2027-01-01T00:00:00.000Z");
/** 25 Dec 2026 runs I to VII; with III defeated, IV has 08:00 to 12:00. */
const NOW = new Date("2026-12-25T09:50:00.000Z");
const unix = (iso: string) => Math.floor(new Date(iso).getTime() / 1000);

const bosses = [1, 2, 3, 4, 5, 6, 7].map((slot) => ({
	beatenAt: slot === 3 ? new Date("2026-12-22T20:54:58.000Z") : null,
	name: `Legend ${slot}`,
	slot,
}));

describe("gameTarget", () => {
	test("the running turn, its mark, the next turn and today", () => {
		const target = gameTarget(bosses, ENDS, NOW);
		expect(target?.slot).toBe(4);
		expect(target?.numeral).toBe("IV");
		expect(target?.name).toBe("Legend 4");
		expect(target?.defeated).toBe(false);
		expect(target?.endsAt).toBe(unix("2026-12-25T12:00:00Z"));
		expect(target?.next).toEqual({
			name: "Legend 5",
			numeral: "V",
			slot: 5,
		});
		expect(target?.today.map((t) => t.slot)).toEqual([1, 2, 4, 5, 6, 7]);
		expect(target?.today[0]?.startsAt).toBe(unix("2026-12-25T00:00:00Z"));
	});

	test("all seven defeated: no target, they do not come back (#1975)", () => {
		const beatenAt = new Date("2026-12-24T00:00:00.000Z");
		const all = bosses.map((b) => ({ ...b, beatenAt }));
		expect(gameTarget(all, ENDS, NOW)).toBeNull();
		const oneLeft = all.map((b) =>
			b.slot === 6 ? { ...b, beatenAt: null } : b
		);
		expect(gameTarget(oneLeft, ENDS, NOW)?.slot).toBe(6);
	});

	test("the next day runs backwards; nothing after the hunt", () => {
		const target = gameTarget(bosses, ENDS, new Date("2026-12-26T00:10:00Z"));
		expect(target?.slot).toBe(7);
		expect(target?.defeated).toBe(false);
		expect(target?.today.map((t) => t.slot)).toEqual([7, 6, 5, 4, 2, 1]);
		expect(gameTarget(bosses, ENDS, ENDS)).toBeNull();
	});
});
