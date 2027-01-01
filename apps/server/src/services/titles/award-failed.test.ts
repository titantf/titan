// The scheduled run of the titles, when one of them cannot be given out.
import { afterAll, beforeAll, beforeEach, expect, spyOn, test } from "bun:test";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { DailyTitleModel, NotificationModel } = await import("@hype/db");
const { DAILY_TITLE_IDS } = await import("@hype/contracts/titles-catalog");
await import("../../services");
const { awardDay, runTitleAwards } = await import("./award");
const { clearTitleHolders } = await import("./holders");
const { addDays, dayStart, utcDayKey } = await import("./periods");
const { clearTitleRaces } = await import("./race");
const { gift, makePlayers, xpDay } = await import("./testing");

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

const NOW = new Date();
const TODAY = utcDayKey(NOW);
const YESTERDAY = addDays(TODAY, -1);

/** The first title that is written fails, once. */
const failFirst = () =>
	spyOn(DailyTitleModel, "updateOne").mockImplementationOnce((() =>
		Promise.reject(new Error("no answer"))) as never);

const holderOf = async (titleId: string) =>
	String(
		(await DailyTitleModel.findOne({ day: TODAY, titleId }).lean())?.userId
	);

/** `giver` has the first title of the list, `runner` a later one. */
async function seed() {
	const [giver, runner, r1, r2, r3] = await makePlayers(5);
	const noon = dayStart(YESTERDAY).getTime() + 12 * 3_600_000;
	await Promise.all([
		...[r1, r2, r3].map((to, i) => gift(giver, to, new Date(noon + i))),
		xpDay(runner, YESTERDAY, 9000),
	]);
	return { giver, runner };
}

test("a title that fails does not take the other titles of the day away (#6480)", async () => {
	expect(DAILY_TITLE_IDS[0]).toBe("gift-giver");
	const { giver, runner } = await seed();
	const spy = failFirst();
	try {
		await expect(awardDay(TODAY, NOW)).rejects.toThrow(
			`1 titles of ${TODAY} could not be given out`
		);
	} finally {
		spy.mockRestore();
	}
	const rows = await DailyTitleModel.find({ day: TODAY }).lean();
	expect(rows.map((row) => row.titleId).sort()).toEqual(
		DAILY_TITLE_IDS.filter((id) => id !== "gift-giver").sort()
	);
	expect(await holderOf("fast-learner")).toBe(runner.id);

	// Another run gives only the one that is missing, and tells its winner.
	const again = await awardDay(TODAY, NOW);
	expect(again.awarded).toEqual([
		{ titleId: "gift-giver", userId: giver.id, value: 3 },
	]);
	expect(
		await NotificationModel.countDocuments({ type: "title.awarded" })
	).toBe(2);
});

test("a week that fails does not take today's titles away (#6480)", async () => {
	const { giver, runner } = await seed();
	// The run starts with the region owners of last week.
	const spy = failFirst();
	try {
		await expect(runTitleAwards(NOW)).rejects.toThrow("not given out in full");
	} finally {
		spy.mockRestore();
	}
	expect(await holderOf("gift-giver")).toBe(giver.id);
	expect(await holderOf("fast-learner")).toBe(runner.id);
	// The next run has nothing left over.
	const { days, weeks } = await runTitleAwards(NOW);
	expect(days.flatMap((day) => day.resting)).toEqual([]);
	expect(weeks.flatMap((week) => week.resting)).toHaveLength(1);
});
