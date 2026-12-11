// Numbers in bot replies are whole: no raw decimals in XP or counts.
import { describe, expect, test } from "bun:test";

import { leaderboardLine } from "../src/commands";

/** A raw decimal in front of "XP". */
const DECIMAL_XP_RE = /\d\.\d+ XP/u;

describe("leaderboard numbers", () => {
	test("country XP is rounded to a whole number with thousands separators", () => {
		const line = leaderboardLine("countries", {
			countryCode: "VN",
			name: "Vietnam",
			players: 1234.6,
			rank: 1,
			score: 1_680_186_942.23,
		});
		expect(line).toContain("1,680,186,942 XP");
		expect(line).toContain("1,235 players");
		expect(line).not.toMatch(DECIMAL_XP_RE);
	});

	test("player XP rounds half up and keeps the KDR's two decimals", () => {
		const line = leaderboardLine("overall", {
			countryCode: null,
			kdr: 1.5,
			level: 40,
			name: "Player",
			rank: 2,
			score: 1_429_918_030.5,
		});
		expect(line).toContain("1,429,918,031 XP");
		expect(line).toContain("1.50 KDR");
	});
});
