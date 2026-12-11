// Seasons: calendar, season documents, the season XP hook and the
// rollover/freeze job. Leaderboards and the profile card are in
// season-boards.test.ts; shared setup in seasons.fixtures.ts.
import { describe, expect, test } from "bun:test";
import type { mongoose } from "@hype/db";
import {
	LedgerEntryModel,
	ProfileModel,
	SeasonBadgeModel,
	SeasonModel,
	SeasonPlayerModel,
	SeasonStandingModel,
} from "@hype/db";
import { xpForLevel } from "@hype/game-contract";

import { seasonRolloverJob } from "../../../jobs/pkg-progression";
import { monthIndex, monthStart, seasonNumberAt, seasonWindow } from "./clock";
import {
	badgesFor,
	FREEZE_GRACE_MS,
	freezeSeason,
	runSeasonRollover,
} from "./freeze";
import { ensureSeasons, latestSeason } from "./seasons";
import {
	DEC_2026,
	give,
	makePlayer,
	NOV_2026,
	S1_END,
	setupSeasonsDatabase,
} from "./seasons.fixtures";

setupSeasonsDatabase();

describe("calendar", () => {
	test("seasons are UTC calendar months (the 1st 00:00 UTC to the next 1st)", () => {
		expect(monthStart(NOV_2026).toISOString()).toBe("2026-11-01T00:00:00.000Z");
		expect(monthStart(S1_END).toISOString()).toBe("2026-12-01T00:00:00.000Z");
		expect(monthStart(new Date("2026-11-30T23:59:59.999Z")).toISOString()).toBe(
			"2026-11-01T00:00:00.000Z"
		);
		const first = monthStart(NOV_2026);
		expect(seasonWindow(first, 1)).toEqual({
			endsAt: S1_END,
			name: "Season 1",
			number: 1,
			startsAt: new Date("2026-11-01T00:00:00Z"),
		});
		// Across the year boundary and February.
		expect(seasonWindow(first, 3)).toMatchObject({
			endsAt: new Date("2027-02-01T00:00:00Z"),
			startsAt: new Date("2027-01-01T00:00:00Z"),
		});
		expect(seasonWindow(first, 4).endsAt.toISOString()).toBe(
			"2027-03-01T00:00:00.000Z"
		);
		expect(seasonWindow(first, 15).startsAt.toISOString()).toBe(
			"2028-01-01T00:00:00.000Z"
		);
		expect(seasonNumberAt(first, NOV_2026)).toBe(1);
		expect(seasonNumberAt(first, DEC_2026)).toBe(2);
		expect(seasonNumberAt(first, new Date("2026-10-31T23:59:59Z"))).toBe(0);
		expect(
			monthIndex(new Date("2027-04-01T00:00:00Z")) - monthIndex(first)
		).toBe(5);
	});
});

describe("season documents", () => {
	test("no season yet: the current month becomes Season 1 at once; reruns change nothing", async () => {
		expect(await latestSeason()).toBeNull();
		const res = await ensureSeasons(NOV_2026);
		expect(res.number).toBe(1);
		await ensureSeasons(NOV_2026);
		const all = await SeasonModel.find({}).lean();
		expect(all).toHaveLength(1);
		expect(all[0]).toMatchObject({
			endsAt: S1_END,
			name: "Season 1",
			number: 1,
			startsAt: new Date("2026-11-01T00:00:00Z"),
			status: "active",
		});
	});

	test("later months open contiguous seasons", async () => {
		await ensureSeasons(NOV_2026);
		const { number } = await ensureSeasons(new Date("2027-02-14T00:00:00Z"));
		expect(number).toBe(4);
		const numbers = (await SeasonModel.find({}).sort({ number: 1 }).lean()).map(
			(s) => [s.number, s.startsAt.toISOString(), s.endsAt.toISOString()]
		);
		expect(numbers).toEqual([
			[1, "2026-11-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z"],
			[2, "2026-12-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z"],
			[3, "2027-01-01T00:00:00.000Z", "2027-02-01T00:00:00.000Z"],
			[4, "2027-02-01T00:00:00.000Z", "2027-03-01T00:00:00.000Z"],
		]);
	});
});

describe("season XP hook", () => {
	test("adds the granted XP to the running season, keeps the country code, never touches a wallet", async () => {
		const p = await makePlayer({ country: "Germany", credits: 100, gems: 5 });
		expect(await give(p, 0)).toBeNull();
		const first = await give(p, 300);
		expect(first).toEqual({
			endsAt: S1_END,
			number: 1,
			xp: 300,
		});
		expect((await give(p, 700))?.xp).toBe(1000);
		const row = await SeasonPlayerModel.findOne({ userId: p.userId }).lean();
		expect(row).toMatchObject({
			country: "DE",
			season: 1,
			steamId: p.steamId,
			xp: 1000,
		});
		const profile = await ProfileModel.findOne({ userId: p.userId }).lean();
		expect(profile).toMatchObject({ credits: 100, gems: 5 });
		expect(await LedgerEntryModel.countDocuments({})).toBe(0);
	});

	test("XP after the month ends goes to the next season, which opens on its first XP", async () => {
		const p = await makePlayer({ country: "FR" });
		await give(p, 500);
		const next = await give(p, 200, DEC_2026);
		expect(next?.number).toBe(2);
		expect(await SeasonModel.countDocuments({ number: 2 })).toBe(1);
		const rows = await SeasonPlayerModel.find({ userId: p.userId })
			.sort({ season: 1 })
			.lean();
		expect(rows.map((r) => [r.season, r.xp])).toEqual([
			[1, 500],
			[2, 200],
		]);
	});

	test("an unknown country is not stored", async () => {
		const p = await makePlayer({ country: "Unknown Country" });
		await give(p, 10);
		const row = await SeasonPlayerModel.findOne({ userId: p.userId }).lean();
		expect(row?.country).toBeUndefined();
	});
});

describe("rollover and freeze", () => {
	test("badges: best placement and the highest level milestone", () => {
		expect(badgesFor(3, { level: 1, rank: 1 })).toEqual([
			{ kind: "top1", label: "Season 3 top 1" },
		]);
		expect(badgesFor(3, { level: 26, rank: 7 })).toEqual([
			{ kind: "top10", label: "Season 3 top 10" },
			{ kind: "level15", label: "Season 3 level 15" },
		]);
		expect(badgesFor(3, { level: 120, rank: 100 }).map((b) => b.kind)).toEqual([
			"top100",
			"level50",
		]);
		expect(badgesFor(3, { level: 4, rank: 101 })).toEqual([]);
		// Monthly milestones: 5, 15, 30, 50 (each exactly at its level).
		expect(
			[5, 14, 15, 29, 30, 49, 50].map(
				(level) => badgesFor(3, { level, rank: 101 })[0]?.kind
			)
		).toEqual([
			"level5",
			"level5",
			"level15",
			"level15",
			"level30",
			"level30",
			"level50",
		]);
	});

	test("waits out the grace, then freezes once: ranks (ties shared), country ranks, level, badges", async () => {
		const a = await makePlayer({ country: "DE" });
		const b = await makePlayer({ country: "DE" });
		const c = await makePlayer({ country: "FR" });
		const d = await makePlayer();
		await give(a, xpForLevel(15));
		await give(b, xpForLevel(15));
		await give(c, 50);
		await give(d, xpForLevel(30) + 1);

		const end = S1_END;
		// Before the grace ran out: Season 2 opens, Season 1 stays active.
		const early = await runSeasonRollover(new Date(end.getTime() + 60_000));
		expect(early).toEqual({ current: 2, frozen: [] });
		expect((await SeasonModel.findOne({ number: 1 }).lean())?.status).toBe(
			"active"
		);

		const at = new Date(end.getTime() + FREEZE_GRACE_MS);
		const done = await runSeasonRollover(at);
		// d: top 1 + level 30, a and b: top 10 + level 15, c: top 10.
		expect(done.frozen).toEqual([{ badges: 7, players: 4, season: 1 }]);
		const s1 = await SeasonModel.findOne({ number: 1 }).lean();
		expect(s1).toMatchObject({ frozenAt: at, players: 4, status: "frozen" });

		const standings = await SeasonStandingModel.find({ season: 1 })
			.sort({ rank: 1, _id: 1 })
			.lean();
		const byUser = new Map(standings.map((s) => [String(s.userId), s]));
		expect(byUser.get(String(d.userId))).toMatchObject({ level: 30, rank: 1 });
		expect(byUser.get(String(d.userId))?.country).toBeUndefined();
		expect(byUser.get(String(a.userId))).toMatchObject({
			country: "DE",
			countryRank: 1,
			level: 15,
			rank: 2,
		});
		expect(byUser.get(String(b.userId))).toMatchObject({
			countryRank: 1,
			rank: 2,
		});
		expect(byUser.get(String(c.userId))).toMatchObject({
			country: "FR",
			countryRank: 1,
			level: 1,
			rank: 4,
		});

		const badgeKinds = async (userId: mongoose.Types.ObjectId) =>
			(await SeasonBadgeModel.find({ userId }).lean())
				.map((x) => x.kind)
				.sort();
		expect(await badgeKinds(d.userId)).toEqual(["level30", "top1"]);
		expect(await badgeKinds(a.userId)).toEqual(["level15", "top10"]);
		expect(await badgeKinds(c.userId)).toEqual(["top10"]);

		// Idempotent: a second freeze of the same season writes no duplicates.
		await freezeSeason(1, { now: at });
		await runSeasonRollover(new Date(at.getTime() + 60_000));
		expect(await SeasonStandingModel.countDocuments({ season: 1 })).toBe(4);
		expect(await SeasonBadgeModel.countDocuments({})).toBe(7);
		// Badges are the only reward: no wallet line.
		expect(await LedgerEntryModel.countDocuments({})).toBe(0);
	});

	test("the job opens Season 1 for the current month on its first run", async () => {
		const result = (await seasonRolloverJob.run({
			alert: async () => undefined,
			log: () => undefined,
			name: "season-rollover",
			signal: new AbortController().signal,
			startedAt: NOV_2026,
			trigger: "manual",
		})) as { current: number };
		expect(result.current).toBe(1);
		expect(seasonRolloverJob.schedule).toBe("*/5 * * * *");
		expect((await latestSeason())?.name).toBe("Season 1");
	});
});
