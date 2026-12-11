// Region owners: one per region for a week, the top earner of the week
// before among the players of that region. The fair comparison (the owner's
// bonus does not count), bought XP, the hours minimum, who is in a region.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import type { TestPlayer } from "./testing";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { DailyTitleModel, NotificationModel } = await import("@hype/db");
const { PLAYER_REGIONS } = await import("@hype/contracts/player-regions");
await import("../../services");
const { awardWeek } = await import("./award");
const { clearTitleHolders, currentHolders, titleRefOf, titleXpBoostPctOf } =
	await import("./holders");
const { weekDays, weekPeriod } = await import("./periods");
const { clearTitleRaces } = await import("./race");
const { regionScores } = await import("./scores");
const t = await import("./testing");

/** The week that is ranked (Mon 30 Nov to Sun 6 Dec 2026) and the week the titles are held. */
const RANKED = "2026-11-30";
const HELD = "2026-12-07";
const NOW = new Date("2026-12-07T00:02:00.000Z");
const [MON, TUE, , , , , SUN] = weekDays(RANKED) as [
	string,
	string,
	string,
	string,
	string,
	string,
	string,
];
const HOURS_5 = 5 * 3600;

/** A week of play: XP earned in game and seconds on a team, on one day. */
async function week(
	player: TestPlayer,
	gameXp: number,
	seconds = HOURS_5,
	day = TUE
) {
	await t.xpDay(player, day, gameXp);
	await t.playDay(player, day, { red: seconds });
}

/** The player owned this region during the ranked week. */
const ownedLastWeek = (player: TestPlayer, region: string) => {
	const period = weekPeriod(RANKED);
	return DailyTitleModel.collection.insertOne({
		awardedAt: period.start,
		boostPct: 15,
		day: RANKED,
		endsAt: period.end,
		period: "week",
		startsAt: period.start,
		steamId: player.steamId,
		titleId: `region-owner:${region}`,
		userId: player.userId,
		value: 1,
	});
};

const rowOf = (region: string) =>
	DailyTitleModel.findOne({
		day: HELD,
		titleId: `region-owner:${region}`,
	}).lean();

beforeAll(async () => {
	await resetTestDatabase();
}, 120_000);

beforeEach(async () => {
	await clearTestDatabase();
	clearTitleHolders();
	clearTitleRaces();
});

afterAll(async () => {
	await clearTestDatabase();
});

describe("who owns a region", () => {
	test("the top earner of each region; a region with nobody rests; one row per region", async () => {
		const sg = await t.makePlayer({ country: "SG" });
		const my = await t.makePlayer({ country: "MY" });
		const de = await t.makePlayer({ country: "DE" });
		// Legacy profiles store the country's name.
		const fr = await t.makePlayer({ country: "France" });
		await week(sg, 50_000);
		await week(my, 80_000);
		await week(de, 30_000);
		await week(fr, 20_000);

		const summary = await awardWeek(HELD, NOW);
		expect(summary.awarded).toEqual([
			{ titleId: "region-owner:sea", userId: my.id, value: 80_000 },
			{ titleId: "region-owner:eu", userId: de.id, value: 30_000 },
		]);
		expect(summary.resting).toHaveLength(PLAYER_REGIONS.length - 2);
		const rows = await DailyTitleModel.find({ day: HELD }).lean();
		expect(rows).toHaveLength(PLAYER_REGIONS.length);
		expect(new Set(rows.map((row) => row.titleId)).size).toBe(rows.length);

		const sea = await rowOf("sea");
		expect(sea?.period).toBe("week");
		expect(sea?.boostPct).toBe(15);
		expect(sea?.startsAt.toISOString()).toBe("2026-12-07T00:00:00.000Z");
		expect(sea?.endsAt.toISOString()).toBe("2026-12-14T00:00:00.000Z");
		expect((await rowOf("na"))?.userId).toBeUndefined();
		expect((await rowOf("na"))?.boostPct).toBe(0);

		// A second run awards nothing more, and nobody is told twice.
		const again = await awardWeek(HELD, NOW);
		expect(again.awarded).toEqual([]);
		expect(again.skipped).toHaveLength(PLAYER_REGIONS.length);
		expect(await DailyTitleModel.countDocuments({ day: HELD })).toBe(
			PLAYER_REGIONS.length
		);
		const notes = await NotificationModel.find({ type: "title.awarded" })
			.sort({ message: 1 })
			.lean();
		expect(notes.map((n) => [String(n.recipientId), n.message])).toEqual([
			[
				de.id,
				"You hold EU Owner this week. You earned 30,000 XP in game last week. You earn 15% more XP in game while you hold it.",
			],
			[
				my.id,
				"You hold SEA Owner this week. You earned 80,000 XP in game last week. You earn 15% more XP in game while you hold it.",
			],
		]);
	});

	test("the week is Monday 00:00 UTC to Sunday: XP on either side of it does not count", async () => {
		const inside = await t.makePlayer({ country: "SG" });
		const outside = await t.makePlayer({ country: "SG" });
		await t.xpDay(inside, MON, 10_000);
		await t.xpDay(inside, SUN, 10_000);
		await t.playDay(inside, MON, { blu: HOURS_5 });
		// The Sunday before and the Monday after.
		await t.xpDay(outside, "2026-11-29", 500_000);
		await t.xpDay(outside, "2026-12-07", 500_000);
		await t.playDay(outside, "2026-11-29", { blu: HOURS_5 });
		await awardWeek(HELD, NOW);
		const sea = await rowOf("sea");
		expect(String(sea?.userId)).toBe(inside.id);
		expect(sea?.value).toBe(20_000);
		await expect(awardWeek("2026-12-08", NOW)).rejects.toThrow(RangeError);
		await expect(awardWeek("2026-12-14", NOW)).rejects.toThrow(RangeError);
	});

	test("the owner's bonus does not count: 115 with the boost loses to 101 without", async () => {
		const holder = await t.makePlayer({ country: "SG" });
		const challenger = await t.makePlayer({ country: "TH" });
		await ownedLastWeek(holder, "sea");
		await week(holder, 115_000);
		await week(challenger, 101_000);
		const race = (await regionScores(RANKED, NOW)).get("sea") ?? [];
		expect(race.map((r) => [r.userId, r.value, r.gameXp])).toEqual([
			[challenger.id, 101_000, 101_000],
			[holder.id, 100_000, 115_000],
		]);
		await awardWeek(HELD, NOW);
		const sea = await rowOf("sea");
		expect(String(sea?.userId)).toBe(challenger.id);
		expect(sea?.value).toBe(101_000);
	});

	test("the owner keeps it by out-earning everybody without the bonus", async () => {
		const holder = await t.makePlayer({ country: "SG" });
		const challenger = await t.makePlayer({ country: "TH" });
		await ownedLastWeek(holder, "sea");
		await week(holder, 120_000);
		await week(challenger, 101_000);
		await awardWeek(HELD, NOW);
		const sea = await rowOf("sea");
		expect(String(sea?.userId)).toBe(holder.id);
		// Stored as earned; only the comparison leaves the bonus out.
		expect(sea?.value).toBe(120_000);
	});

	test("bought XP does not count: only XP earned in game", async () => {
		const buyer = await t.makePlayer({ country: "US" });
		const grinder = await t.makePlayer({ country: "CA" });
		// 900,000 XP from packs and the collection book, 10,000 earned in game.
		await t.xpDay(buyer, TUE, 10_000, 910_000);
		await t.playDay(buyer, TUE, { red: HOURS_5 });
		await week(grinder, 40_000);
		await awardWeek(HELD, NOW);
		const na = await rowOf("na");
		expect(String(na?.userId)).toBe(grinder.id);
		expect(na?.value).toBe(40_000);
	});

	test("five hours played to win; a region where nobody played that much rests", async () => {
		const sprinter = await t.makePlayer({ country: "AU" });
		const regular = await t.makePlayer({ country: "NZ" });
		const idler = await t.makePlayer({ country: "BR" });
		await week(sprinter, 90_000, HOURS_5 - 1);
		await week(regular, 20_000, HOURS_5);
		// Ten hours connected, nine of them AFK.
		await t.xpDay(idler, TUE, 70_000);
		await t.playDay(idler, TUE, { afk: 9 * 3600, red: 10 * 3600 });
		const races = await regionScores(RANKED, NOW);
		expect(
			(races.get("oce") ?? []).map((r) => [r.userId, r.qualified])
		).toEqual([
			[sprinter.id, false],
			[regular.id, true],
		]);
		await awardWeek(HELD, NOW);
		expect(String((await rowOf("oce"))?.userId)).toBe(regular.id);
		expect((await rowOf("sa"))?.userId).toBeUndefined();
	});

	test("no country, an unknown country and banned players are in no race; a private profile can win", async () => {
		const stateless = await t.makePlayer({ country: "" });
		const unknown = await t.makePlayer({ country: "Atlantis" });
		const banned = await t.makePlayer({ country: "JP" });
		const hidden = await t.makePlayer({
			country: "KR",
			settings: { privateProfile: true },
		});
		await week(stateless, 900_000);
		await week(unknown, 900_000);
		await week(banned, 900_000);
		await week(hidden, 5000);
		await t.banBySteam(banned);
		const races = await regionScores(RANKED, NOW);
		const everybody = [...races.values()].flat().map((r) => r.userId);
		expect(everybody).toEqual([hidden.id]);
		expect(races.get("asia")?.[0]?.isPrivate).toBe(true);
		await awardWeek(HELD, NOW);
		expect(String((await rowOf("asia"))?.userId)).toBe(hidden.id);
		// The boost and the chip are theirs like anybody's.
		await currentHolders(NOW);
		expect(titleRefOf(hidden.id, NOW)).toEqual({ id: "region-owner:asia" });
		expect(await titleXpBoostPctOf(hidden.id, NOW)).toBe(15);
		expect(await titleXpBoostPctOf(banned.id, NOW)).toBe(0);
	});
});
