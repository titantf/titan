// The Time played (#161) and Richest (#107) boards: the period switch, the
// hours figure and their podiums.
import { describe, expect, test } from "bun:test";
import type { PlaytimeRow, RichestRow } from "@hype/contracts/stats";

import {
	playtimePodiumEntries,
	richestPodiumEntries,
} from "@/components/leaderboards/podium/board-podiums";

import { formatHours } from "./format";
import { playtimeHref, playtimePeriodOf } from "./period";

const player = (i: number) => ({
	avatar: `https://avatars.steamstatic.com/${i}_full.jpg`,
	name: `Player ${i}`,
	nameColor: "",
	steamId: `7656119800000000${i}`,
});

const played = (
	i: number,
	seconds: number,
	withProfile = true
): PlaytimeRow => ({
	player: withProfile ? player(i) : null,
	rank: i,
	seconds,
	steamId: `7656119800000000${i}`,
});

const rich = (i: number, totalCents: number): RichestRow => ({
	creditsCents: totalCents,
	itemsCents: 0,
	player: player(i),
	rank: i,
	totalCents,
});

describe("period switch", () => {
	test("this week unless the link asks for all time", () => {
		expect(playtimePeriodOf("all")).toBe("all");
		expect(playtimePeriodOf("week")).toBe("week");
		expect(playtimePeriodOf("")).toBe("week");
		expect(playtimePeriodOf("month")).toBe("week");
	});

	test("this week is the plain page", () => {
		expect(playtimeHref("/leaderboards/playtime", "week")).toBe(
			"/leaderboards/playtime"
		);
		expect(playtimeHref("/leaderboards/playtime", "all")).toBe(
			"/leaderboards/playtime?period=all"
		);
	});
});

describe("hours", () => {
	test("seconds read as hours with one decimal", () => {
		expect(formatHours(5400)).toBe("1.5");
		expect(formatHours(3600 * 1204)).toBe("1,204");
		expect(formatHours(0)).toBe("0");
	});
});

describe("podiums", () => {
	test("Time played: hours on the plaque, a bare SteamID without a profile", () => {
		const entries = playtimePodiumEntries([
			played(1, 36_000),
			played(2, 18_000, false),
			played(3, 9000),
			played(4, 3600),
		]);
		expect(entries.map((e) => e.rank)).toEqual([1, 2, 3]);
		expect(entries[0]).toMatchObject({
			href: "/u/76561198000000001",
			name: "Player 1",
			value: "10 hours",
		});
		expect(entries[1]?.name).toBe("76561198000000002");
		expect(entries[1]?.href).toBeUndefined();
		expect(entries[1]?.figure).toBeUndefined();
	});

	test("Richest: net worth on the plaque", () => {
		const entries = richestPodiumEntries([rich(1, 123_456)]);
		expect(entries).toHaveLength(1);
		expect(entries[0]?.value).toBe("$1,234.56 credits");
		expect(entries[0]?.href).toBe("/u/76561198000000001");
	});
});
