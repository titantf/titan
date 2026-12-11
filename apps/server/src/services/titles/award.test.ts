// Giving the daily titles out: one row per title and day, written once
// (running twice changes nothing), a missed day backfilled, the winner told,
// and the chip on every player reference while the title is held.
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

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { DailyTitleModel, NotificationModel, ProfileModel } = await import(
	"@hype/db"
);
const { DAILY_TITLE_IDS } = await import("@hype/contracts/titles-catalog");
await import("../../services");
const { toUserHit } = await import("../core/search");
const { loadUserCards } = await import("../core/user-cards");
const { toAuthorSummary } = await import("../social/authors");
const { playerRef } = await import("../stats/player-ref");
const { awardDay, runTitleAwards } = await import("./award");
const { gameTitleOf } = await import("./game-tag");
const { clearTitleHolders, currentHolders, titleRefOf } = await import(
	"./holders"
);
const { addDays, dayStart, utcDayKey } = await import("./periods");
const { clearTitleRaces } = await import("./race");
const t = await import("./testing");

/** Titles are held TODAY (the real clock: player references read it) and were won yesterday. */
const NOW = new Date();
const TODAY = utcDayKey(NOW);
const YESTERDAY = addDays(TODAY, -1);
const at = (hour: number, day = YESTERDAY) =>
	new Date(dayStart(day).getTime() + hour * 3_600_000);

const rowsOf = (day: string) =>
	DailyTitleModel.find({ day, period: "day" }).sort({ titleId: 1 }).lean();

/** `giver` gifts three players and plays three hours; `runner` earns XP. */
async function seedYesterday() {
	const [giver, runner, r1, r2, r3] = await t.makePlayers(5);
	await Promise.all([
		...[r1, r2, r3].map((to, i) => t.gift(giver, to, at(10 + i))),
		t.playDay(giver, YESTERDAY, { blu: 5400, red: 5400 }),
		t.xpDay(runner, YESTERDAY, 9000),
	]);
	return { giver, runner };
}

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

describe("awardDay", () => {
	test("one row per title: the winners hold today, the rest of the titles rest", async () => {
		const { giver, runner } = await seedYesterday();
		const summary = await awardDay(TODAY, NOW);
		expect(summary.day).toBe(TODAY);
		expect(summary.awarded).toEqual([
			{ titleId: "gift-giver", userId: giver.id, value: 3 },
			{ titleId: "fast-learner", userId: runner.id, value: 9000 },
			{ titleId: "clock-puncher", userId: giver.id, value: 10_800 },
		]);
		expect(summary.resting.sort()).toEqual(
			DAILY_TITLE_IDS.filter(
				(id) => !["gift-giver", "fast-learner", "clock-puncher"].includes(id)
			).sort()
		);
		expect(summary.skipped).toEqual([]);

		const rows = await rowsOf(TODAY);
		expect(rows).toHaveLength(DAILY_TITLE_IDS.length);
		const gift = rows.find((row) => row.titleId === "gift-giver");
		expect(String(gift?.userId)).toBe(giver.id);
		expect(gift?.steamId).toBe(giver.steamId);
		expect(gift?.value).toBe(3);
		expect(gift?.boostPct).toBe(0);
		expect(gift?.startsAt.toISOString()).toBe(dayStart(TODAY).toISOString());
		expect(gift?.endsAt.toISOString()).toBe(
			dayStart(addDays(TODAY, 1)).toISOString()
		);
		expect(gift?.awardedAt.toISOString()).toBe(NOW.toISOString());
		const resting = rows.find((row) => row.titleId === "coin-shark");
		expect(resting?.userId).toBeUndefined();
		expect(resting?.value).toBe(0);
	});

	test("the winner is told once, with the number in plain words", async () => {
		const { giver, runner } = await seedYesterday();
		await awardDay(TODAY, NOW);
		const notes = await NotificationModel.find({ type: "title.awarded" })
			.sort({ message: 1 })
			.lean();
		expect(
			notes.map((n) => [String(n.recipientId), n.title, n.message])
		).toEqual([
			[
				giver.id,
				"Title of the day",
				"You hold Clock Puncher today. You played 3 h yesterday.",
			],
			[
				runner.id,
				"Title of the day",
				"You hold Fast Learner today. You earned 9,000 XP in game yesterday.",
			],
			[
				giver.id,
				"Title of the day",
				"You hold Gift Giver today. You gifted 3 players yesterday.",
			],
		]);
		expect(notes[0]?.payload?.href).toBe("/titles");
	});

	test("running it again changes nothing, even when the data has changed since", async () => {
		const { giver } = await seedYesterday();
		await awardDay(TODAY, NOW);
		const before = await rowsOf(TODAY);
		// A late number for yesterday that would have won, and one that would
		// have filled a resting title.
		const [late, o1, o2, o3, o4] = await t.makePlayers(5);
		await Promise.all(
			[o1, o2, o3, o4].map((to, i) => t.gift(late, to, at(1 + i)))
		);
		await Promise.all([1, 2, 3].map((hour) => t.contractDone(late, at(hour))));
		const again = await awardDay(TODAY, new Date(NOW.getTime() + 60_000));
		expect(again.awarded).toEqual([]);
		expect(again.resting).toEqual([]);
		expect(again.skipped).toEqual([...DAILY_TITLE_IDS]);
		expect(await rowsOf(TODAY)).toEqual(before);
		expect(await NotificationModel.countDocuments({})).toBe(3);
		const gift = before.find((row) => row.titleId === "gift-giver");
		expect(String(gift?.userId)).toBe(giver.id);
	});

	test("two runs at the same time write each title once", async () => {
		await seedYesterday();
		const [a, b] = await Promise.all([
			awardDay(TODAY, NOW),
			awardDay(TODAY, NOW),
		]);
		expect(await rowsOf(TODAY)).toHaveLength(DAILY_TITLE_IDS.length);
		expect(await NotificationModel.countDocuments({})).toBe(3);
		expect(a.awarded.length + b.awarded.length).toBe(3);
	});

	test("a missed day is backfilled from its own day before, without telling anybody", async () => {
		const [p, r1, r2, r3] = await t.makePlayers(4);
		const missed = addDays(TODAY, -2);
		const ranked = addDays(TODAY, -3);
		await Promise.all(
			[r1, r2, r3].map((to, i) => t.gift(p, to, at(5 + i, ranked)))
		);
		const summary = await awardDay(missed, NOW);
		expect(summary.awarded).toEqual([
			{ titleId: "gift-giver", userId: p.id, value: 3 },
		]);
		expect(await rowsOf(missed)).toHaveLength(DAILY_TITLE_IDS.length);
		expect(await rowsOf(TODAY)).toHaveLength(0);
		// The period is over: no "you hold it today".
		expect(await NotificationModel.countDocuments({})).toBe(0);
		// And nobody holds it now.
		expect(await currentHolders(NOW)).toEqual([]);
	});

	test("a day that has not started cannot be awarded", async () => {
		await expect(awardDay(addDays(TODAY, 1), NOW)).rejects.toThrow(RangeError);
		await expect(awardDay("not-a-day", NOW)).rejects.toThrow(RangeError);
		expect(await DailyTitleModel.countDocuments({})).toBe(0);
	});
});

describe("the scheduled run", () => {
	test("awards today, catches up the days a missed run left out, and is safe to repeat", async () => {
		await seedYesterday();
		const first = await runTitleAwards(NOW);
		expect(first.days.map((d) => d.day)).toEqual([
			addDays(TODAY, -3),
			addDays(TODAY, -2),
			YESTERDAY,
			TODAY,
		]);
		expect(first.days.at(-1)?.awarded).toHaveLength(3);
		const total = await DailyTitleModel.countDocuments({});
		const second = await runTitleAwards(NOW);
		expect(
			second.days.every((d) => d.awarded.length + d.resting.length === 0)
		).toBe(true);
		expect(
			second.weeks.every((w) => w.awarded.length + w.resting.length === 0)
		).toBe(true);
		expect(await DailyTitleModel.countDocuments({})).toBe(total);
		expect(await NotificationModel.countDocuments({})).toBe(3);
	});
});

describe("the title on player references", () => {
	test("one chip: the highest-priority title, the others by name", async () => {
		const { giver, runner } = await seedYesterday();
		const [nobody] = await t.makePlayers(1);
		await awardDay(TODAY, NOW);

		// Gift Giver outranks Clock Puncher.
		expect(titleRefOf(giver.id)).toBeNull();
		await currentHolders(NOW);
		expect(titleRefOf(giver.id)).toEqual({
			id: "gift-giver",
			others: ["Clock Puncher"],
		});
		expect(titleRefOf(runner.userId)).toEqual({ id: "fast-learner" });
		expect(titleRefOf(nobody.id)).toBeNull();

		const cards = await loadUserCards([giver.id, runner.id, nobody.id]);
		expect(cards.get(giver.id)?.title).toEqual({
			id: "gift-giver",
			others: ["Clock Puncher"],
		});
		expect(cards.get(runner.id)?.title).toEqual({ id: "fast-learner" });
		expect(cards.get(nobody.id)?.title).toBeUndefined();

		const profile = await ProfileModel.findOne({
			userId: runner.userId,
		}).lean();
		if (!profile) {
			throw new Error("profile missing");
		}
		// Search hits, feed and directory authors, leaderboard rows.
		expect(toUserHit(profile).title).toEqual({ id: "fast-learner" });
		expect(toAuthorSummary(profile as never, "user").title).toEqual({
			id: "fast-learner",
		});
		expect(playerRef(profile as never).title).toEqual({ id: "fast-learner" });
		// The game snapshot: one tag, in the tone's chat colour.
		expect(await gameTitleOf(giver.userId, NOW)).toEqual({
			color: "F2695C",
			name: "Gift Giver",
			xpBoostPct: 0,
		});
		expect(await gameTitleOf(nobody.userId, NOW)).toEqual({
			color: "",
			name: "",
			xpBoostPct: 0,
		});
	});

	test("the chip is gone the moment the day is over", async () => {
		const { giver } = await seedYesterday();
		await awardDay(TODAY, NOW);
		await currentHolders(NOW);
		const lastMoment = new Date(dayStart(addDays(TODAY, 1)).getTime() - 1);
		const nextDay = dayStart(addDays(TODAY, 1));
		expect(titleRefOf(giver.id, lastMoment)?.id).toBe("gift-giver");
		expect(titleRefOf(giver.id, nextDay)).toBeNull();
		expect(await currentHolders(nextDay)).toEqual([]);
	});
});
