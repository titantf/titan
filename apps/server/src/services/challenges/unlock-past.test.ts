// Every past challenge pack can be played again (#751, part 1): the one-time
// step that takes the end date off expired packs (battle pass packs kept)
// and makes every weekly pack live, in week order. Pure rules first, then
// the step against the local replica set.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	CampaignModel,
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeSetModel,
	mongoose,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { gamePriority, isLive } from "./rules";
import {
	isBattlePassPack,
	planUnlock,
	resetUnlockPastPacksMemo,
	UNLOCK_PAST_MIGRATION_ID,
	unlockPastPacksOnce,
	weeklyDates,
	weekNumber,
} from "./unlock-past";

setDefaultTimeout(60_000);

const DAY = 86_400_000;
const NOW = new Date("2026-12-22T12:00:00Z");
const WEEK_1_START = new Date("2026-12-14T00:00:00Z");
const OLD = new Date("2019-10-01T00:00:00Z");

interface MarkerDoc {
	_id: string;
	unexpired?: unknown[];
}

describe("rules", () => {
	test("only plain weekly pack names are weekly", () => {
		expect(weekNumber("Week 1")).toBe(1);
		expect(weekNumber(" week 10 ")).toBe(10);
		expect(weekNumber("Week 1 - Yiresa")).toBeNull();
		expect(weekNumber("Weekly Challenges")).toBeNull();
	});

	test("a battle pass pack is told by its name, group or campaign", () => {
		const campaigns = ["Killing Camp", "Tour of Destruction", "TD"];
		expect(isBattlePassPack("Battle Pass Week", "", campaigns)).toBe(true);
		expect(isBattlePassPack("Week 3", "Killing Camp", campaigns)).toBe(true);
		const tier = "Tour of Destruction: Tier 2";
		expect(isBattlePassPack(tier, "", [])).toBe(false);
		expect(isBattlePassPack(tier, "", campaigns)).toBe(true);
		// Campaign names of two letters or less are ignored: they match too much.
		expect(isBattlePassPack("Goodbye 2020", "Events", ["20"])).toBe(false);
		expect(isBattlePassPack("Death-a-Thon 2019", "", campaigns)).toBe(false);
	});

	test("weekly packs are dated a minute apart below the earliest start", () => {
		const dates = weeklyDates(
			[
				{ id: "w1", name: "Week 1", unlockAt: WEEK_1_START },
				{
					id: "w2",
					name: "Week 2",
					unlockAt: new Date(NOW.getTime() + DAY),
				},
				{ id: "w3", name: "Week 3", unlockAt: null },
			],
			NOW
		);
		expect(dates.get("w1")?.getTime()).toBe(WEEK_1_START.getTime() - 60_000);
		expect(dates.get("w2")?.getTime()).toBe(WEEK_1_START.getTime() - 120_000);
		expect(dates.get("w3")?.getTime()).toBe(WEEK_1_START.getTime() - 180_000);
	});

	test("the plan unexpires past packs, keeps battle pass packs and makes every week live", () => {
		const cat = new mongoose.Types.ObjectId();
		const pack = (name: string, expiresAt: Date | null, unlockAt: Date) => ({
			_id: new mongoose.Types.ObjectId(),
			categoryId: cat,
			expiresAt,
			name,
			unlockAt,
		});
		const sets = [
			pack("Death-a-Thon 2019", new Date("2019-11-05T00:00:00Z"), OLD),
			pack("Killing Camp: Tier 1", new Date("2026-01-01T00:00:00Z"), OLD),
			pack("Smissmas 2026", new Date(NOW.getTime() + 10 * DAY), OLD),
			pack("Week 1", null, WEEK_1_START),
			pack("Week 10", null, new Date("2027-02-15T00:00:00Z")),
		];
		const plan = planUnlock(sets, new Map(), ["Killing Camp"], NOW);
		expect(plan.unexpired.map((s) => s.name)).toEqual(["Death-a-Thon 2019"]);
		expect(plan.keptLocked.map((s) => s.name)).toEqual([
			"Killing Camp: Tier 1",
		]);
		expect(plan.weekly.map((s) => s.name)).toEqual(["Week 1", "Week 10"]);
		// 2 weekly updates and 1 end date taken off; Smissmas is not touched.
		expect(plan.setWrites).toHaveLength(3);
		expect(plan.challengeWrites).toHaveLength(3);
	});
});

describe("the step", () => {
	const models = [
		CampaignModel,
		ChallengeCategoryModel,
		ChallengeModel,
		ChallengeSetModel,
	];
	const markers = () =>
		mongoose.connection.collection<MarkerDoc>("data_migrations");

	beforeAll(async () => {
		await mongoose.connect(SERVER_TEST_DB_URL);
		await resetTestDatabase();
		await Promise.all(
			models.map((m) => m.createCollection().then(() => m.syncIndexes()))
		);
	});

	afterAll(async () => {
		await clearTestDatabase();
		await mongoose.disconnect();
	});

	beforeEach(async () => {
		await Promise.all(models.map((m) => m.collection.deleteMany({})));
		await markers().deleteMany({});
		resetUnlockPastPacksMemo();
	});

	async function seed() {
		const category = await ChallengeCategoryModel.create({
			enabled: true,
			name: "Weekly Challenges",
		});
		const make = (
			name: string,
			fields: {
				enabled?: boolean;
				eventId?: mongoose.Types.ObjectId;
				expiresAt?: Date | null;
				unlockAt: Date;
			}
		) =>
			ChallengeSetModel.create({
				categoryId: category._id,
				enabled: fields.enabled ?? true,
				eventId: fields.eventId ?? null,
				expiresAt: fields.expiresAt ?? null,
				name,
				unlockAt: fields.unlockAt,
			});
		const sets = {
			battlePass: await make("Battle Pass Tier 1", {
				expiresAt: new Date("2026-06-01T00:00:00Z"),
				unlockAt: OLD,
			}),
			deathAThon: await make("Death-a-Thon 2019", {
				expiresAt: new Date("2019-11-05T00:00:00Z"),
				unlockAt: OLD,
			}),
			// The campaign of an event stays ended (#1495).
			event: await make("Boss Night", {
				eventId: new mongoose.Types.ObjectId(),
				expiresAt: new Date("2026-06-01T00:00:00Z"),
				unlockAt: OLD,
			}),
			off: await make("Wrath of the Lamb", {
				enabled: false,
				expiresAt: new Date("2020-01-01T00:00:00Z"),
				unlockAt: OLD,
			}),
			week1: await make("Week 1", { unlockAt: WEEK_1_START }),
			week2: await make("Week 2", {
				unlockAt: new Date("2026-12-28T00:00:00Z"),
			}),
		};
		// An undated challenge (import gap) and one dated after now.
		const undated = new mongoose.Types.ObjectId();
		const later = new mongoose.Types.ObjectId();
		await ChallengeModel.collection.insertMany([
			{ _id: undated, name: "Old", points: 5, setId: sets.deathAThon._id },
			{
				_id: later,
				name: "Wave 2",
				points: 5,
				setId: sets.week2._id,
				unlockAt: new Date("2026-12-30T00:00:00Z"),
			},
		]);
		return { later, sets, undated };
	}

	test("past packs never end, weeks are live in order, and a re-run is a no-op", async () => {
		const { later, sets, undated } = await seed();
		const result = await unlockPastPacksOnce(NOW);
		expect(result).toMatchObject({
			challengesDated: 2,
			keptLocked: ["Battle Pass Tier 1"],
			unexpired: ["Death-a-Thon 2019"],
		});
		expect(result?.weekly.sort()).toEqual(["Week 1", "Week 2"]);

		const get = (id: mongoose.Types.ObjectId) =>
			ChallengeSetModel.findById(id).lean();
		const [deathAThon, battlePass, off, week1, week2] = await Promise.all([
			get(sets.deathAThon._id),
			get(sets.battlePass._id),
			get(sets.off._id),
			get(sets.week1._id),
			get(sets.week2._id),
		]);
		expect(deathAThon && isLive(deathAThon, NOW)).toBe(true);
		expect(battlePass?.expiresAt).toEqual(new Date("2026-06-01T00:00:00Z"));
		expect((await get(sets.event._id))?.expiresAt).toEqual(
			new Date("2026-06-01T00:00:00Z")
		);
		expect(off).toMatchObject({ enabled: false });
		expect(off?.expiresAt).toEqual(new Date("2020-01-01T00:00:00Z"));
		expect(week2 && isLive(week2, NOW)).toBe(true);
		// Week 1 first, then Week 2, then the old pack.
		const slot = (s: typeof week1) => ({
			code: s?.code,
			expiresAt: s?.expiresAt,
			pinned: false,
			unlockAt: s?.unlockAt,
		});
		const order = [deathAThon, week2, week1].sort((a, b) =>
			gamePriority(slot(a), slot(b))
		);
		expect(order.map((s) => s?.name)).toEqual([
			"Week 1",
			"Week 2",
			"Death-a-Thon 2019",
		]);

		const challenge = (id: mongoose.Types.ObjectId) =>
			ChallengeModel.collection.findOne({ _id: id });
		expect((await challenge(undated))?.unlockAt).toEqual(OLD);
		expect((await challenge(later))?.unlockAt).toEqual(week2?.unlockAt);

		const marker = await markers().findOne({ _id: UNLOCK_PAST_MIGRATION_ID });
		expect(marker?.unexpired).toHaveLength(1);

		// Staff put an end date back: the step does not run again.
		resetUnlockPastPacksMemo();
		const end = new Date(NOW.getTime() + DAY);
		await ChallengeSetModel.updateOne(
			{ _id: sets.deathAThon._id },
			{ $set: { expiresAt: end } }
		);
		expect(await unlockPastPacksOnce(NOW)).toBeNull();
		expect((await get(sets.deathAThon._id))?.expiresAt).toEqual(end);
	});
});
