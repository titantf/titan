// XP reaches the site a few seconds after it was earned: the XP of a season's
// last seconds counts for that season, not for the next one.
import { describe, expect, spyOn, test } from "bun:test";
import { mongoose, SeasonModel, SeasonPlayerModel } from "@hype/db";

import { grantSeasonXp } from "../../game/core/xp-settle";
import { addSeasonPlaytime } from "../../game/economy/progress";
import { FREEZE_GRACE_MS } from "./freeze";
import { makePlayer, S1_END, setupSeasonsDatabase } from "./seasons.fixtures";
import { addSeasonStats, addSeasonXp, LATE_XP_MS, seasonXpTime } from "./xp";

setupSeasonsDatabase();

const at = (ms: number) => new Date(S1_END.getTime() + ms);

/** Grant XP the way the reward kernel does, and return what the game is told. */
async function grant(
	p: Awaited<ReturnType<typeof makePlayer>>,
	earnedAt: Date,
	receivedAt: Date
) {
	const hot: string[] = [];
	const ctx = {
		hot: (_steamId: string, path: string) => hot.push(path),
		occurredAt: earnedAt,
		receivedAt,
		session: undefined,
	} as unknown as Parameters<typeof grantSeasonXp>[0];
	await grantSeasonXp(ctx, { ...p, country: null, rebirths: 0 }, 100);
	return hot;
}

const xpBySeason = async (p: Awaited<ReturnType<typeof makePlayer>>) =>
	(
		await SeasonPlayerModel.find({ userId: p.userId })
			.sort({ season: 1 })
			.lean<{ season: number; xp: number }[]>()
	).map((r) => [r.season, r.xp]);

/** Report a minute on a team the way the playtime handler does. */
const playMinute = (
	p: Awaited<ReturnType<typeof makePlayer>>,
	earnedAt: Date,
	receivedAt: Date
) =>
	addSeasonPlaytime(
		{
			occurredAt: earnedAt,
			receivedAt,
			server: { trust: "official" },
			session: undefined,
			steamId: p.steamId,
			userId: p.userId,
		} as unknown as Parameters<typeof addSeasonPlaytime>[0],
		{ blu: 60, red: 0 }
	);

const playedBySeason = async (p: Awaited<ReturnType<typeof makePlayer>>) =>
	(
		await SeasonPlayerModel.find({ userId: p.userId })
			.sort({ season: 1 })
			.lean<{ season: number; stats?: { timePlayed?: number } }[]>()
	).map((r) => [r.season, r.stats?.timePlayed]);

describe("stats that arrive after the season ended", () => {
	test("a few seconds late still counts for the old season", async () => {
		const p = await makePlayer();
		await playMinute(p, at(-5000), at(15_000));
		expect(await playedBySeason(p)).toEqual([[1, 60]]);
	});

	test("a report from a long outage does not change the finished season", async () => {
		const p = await makePlayer();
		await playMinute(p, at(-60_000), at(-55_000));
		await playMinute(p, at(-5000), at(LATE_XP_MS));
		expect(await playedBySeason(p)).toEqual([
			[1, 60],
			[2, 60],
		]);
	});
});

describe("the season in a transaction (#4611)", () => {
	test("is read once per try, and late XP still finds the season before", async () => {
		const p = await makePlayer();
		await grant(p, at(-60_000), at(-55_000));
		await grant(p, at(1000), at(1000));
		const session = await mongoose.startSession();
		const read = spyOn(SeasonModel, "findOne");
		const add = async (now: Date) => {
			await addSeasonXp({ ...p, country: null, now, session, xp: 50 });
			await addSeasonStats({ ...p, inc: { kills: 2 }, now, session });
		};
		try {
			session.startTransaction();
			await add(at(2000));
			expect(read).toHaveBeenCalledTimes(1);
			await session.abortTransaction();

			// A new try keeps nothing of the one before.
			session.startTransaction();
			await add(at(2000));
			expect(read).toHaveBeenCalledTimes(2);
			await add(at(-5000));
			await session.commitTransaction();
		} finally {
			read.mockRestore();
			await session.endSession();
		}
		expect(await xpBySeason(p)).toEqual([
			[1, 150],
			[2, 150],
		]);
		const rows = await SeasonPlayerModel.find({ userId: p.userId })
			.sort({ season: 1 })
			.lean<{ stats?: { kills?: number } }[]>();
		expect(rows.map((r) => r.stats?.kills)).toEqual([2, 2]);
	});
});

describe("XP that arrives after the season ended", () => {
	test("counts for the season it was earned in, and leaves the new level alone", async () => {
		const p = await makePlayer();
		expect(await grant(p, at(-60_000), at(-55_000))).toContain("season.xp");
		expect(await grant(p, at(-5000), at(15_000))).toEqual([]);
		expect(await xpBySeason(p)).toEqual([[1, 200]]);
	});

	test("XP earned in the new season goes to the new season", async () => {
		const p = await makePlayer();
		await grant(p, at(-5000), at(-1000));
		expect(await grant(p, at(1000), at(15_000))).toContain("season.xp");
		expect(await xpBySeason(p)).toEqual([
			[1, 100],
			[2, 100],
		]);
	});

	test("the wait ends before the standings are fixed; later XP counts by its arrival", () => {
		expect(LATE_XP_MS).toBeLessThan(FREEZE_GRACE_MS);
		expect(seasonXpTime(at(-1), at(LATE_XP_MS - 1))).toEqual(at(-1));
		expect(seasonXpTime(at(-1), at(LATE_XP_MS))).toEqual(at(LATE_XP_MS));
		// A game server's clock that runs ahead opens no later season.
		expect(seasonXpTime(at(1), at(-1))).toEqual(at(-1));
	});
});
