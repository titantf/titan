// Which rounds count in a win run, and for whom (titantf/titan#213).
import { describe, expect, test } from "bun:test";

import { roundResults } from "./rounds";

type Round = Parameters<typeof roundResults>[0];
type Played = Round["played"][number];

const RED = 2;
const BLU = 3;
const ME = "76561198000004321";
const SECONDS = 600;

const players = (team: 2 | 3, count: number): Played[] =>
	Array.from({ length: count }, (_, index) => ({
		left: false,
		seconds: SECONDS,
		steamId: `7656119800000${team}0${String(index).padStart(2, "0")}`,
		team,
	}));

/** My result in a round of three others on RED and four on BLU. */
function mine(me: Partial<Played>, round: Partial<Round> = {}) {
	const results = roundResults({
		played: [
			{ left: false, seconds: SECONDS, steamId: ME, team: RED, ...me },
			...players(RED, 3),
			...players(BLU, 4),
		],
		seconds: SECONDS,
		winner: "red",
		...round,
	});
	return results.find(({ steamId }) => steamId === ME)?.won ?? null;
}

describe("a round", () => {
	test("won and lost", () => {
		expect(mine({})).toBe(true);
		expect(mine({}, { winner: "blu" })).toBe(false);
		expect(mine({}, { winner: "stalemate" })).toBeNull();
	});

	test("too short, or too few players on one team: nothing", () => {
		expect(mine({ seconds: 119 }, { seconds: 119 })).toBeNull();
		const red = players(RED, 12);
		const few = { seconds: SECONDS, winner: "red" } as const;
		expect(
			roundResults({ ...few, played: [...red, ...players(BLU, 3)] })
		).toEqual([]);
		expect(
			roundResults({ ...few, played: [...red, ...players(BLU, 4)] })
		).toHaveLength(16);
	});

	test("everybody on one side, as on Slender Fortress: nothing", () => {
		const played = players(RED, 12);
		for (const winner of ["red", "blu"] as const) {
			expect(roundResults({ played, seconds: SECONDS, winner })).toEqual([]);
		}
	});

	test("the same player twice is one player", () => {
		const blu = players(BLU, 3);
		expect(
			roundResults({
				played: [...players(RED, 4), ...blu, ...blu],
				seconds: SECONDS,
				winner: "red",
			})
		).toEqual([]);
	});

	test("less than half of it played: nothing, and not one of the four", () => {
		expect(mine({ seconds: SECONDS / 2 - 1 })).toBeNull();
		expect(mine({ seconds: SECONDS / 2 })).toBe(true);
	});

	test("who left, went away or changed teams can only lose", () => {
		expect(mine({ left: true })).toBeNull();
		expect(mine({ left: true }, { winner: "blu" })).toBe(false);
	});
});
