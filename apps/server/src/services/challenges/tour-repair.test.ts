// What the saved waves prove for the steps of the Tour of Destruction that
// never counted it (titantf/titan#727): up to the proven total, never down.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeSetModel,
	LawModuleModel,
	mongoose,
	NovusWaveModel,
	UserChallengeModel,
} from "@hype/db";

import { SERVER_TEST_DB_URL } from "../../testing/db";
import { setupTestDb } from "../commerce/test-helpers";
import { player } from "../farm/test-helpers";
import {
	repairTourSteps,
	repairTourStepsOnce,
	TOUR_REPAIR_ID,
} from "./tour-repair";

// The game domains register the counters on import, as in the running server,
// and connect to DATABASE_URL.
process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
await import("../game");

setDefaultTimeout(30_000);
setupTestDb("tour-repair");

const NOW = new Date("2026-12-27T20:00:00Z");
const PLAYED = new Date("2026-12-26T12:00:00Z");
const RECEIVED = new Date("2026-12-24T12:00:00Z");
const markers = () =>
	mongoose.connection.collection<{ _id: string }>("data_migrations");

const STEPS = [
	{ code: "collect_money", name: "Credits", points: 500 },
	{ code: "damage", name: "Damage", points: 50_000 },
	{ code: "headshot_damage", name: "Headshots", points: 30_000 },
	{ code: "kill_bomb_carrier", name: "Bomb Carriers", points: 50 },
	{ code: "kill", giant: true, name: "Giants", points: 30 },
	{ code: "kill", name: "Robots", points: 300 },
	{ code: "complete_mission", name: "Complete Act I", points: 1 },
];

beforeAll(async () => {
	const codes = [...new Set(STEPS.map(({ code }) => code))];
	const modules = await LawModuleModel.insertMany(
		codes.map((code) => ({ code }))
	);
	const category = await ChallengeCategoryModel.create({
		description: "Tour",
		name: "Tour of Destruction",
	});
	const unlockAt = new Date("2018-12-25T00:00:00Z");
	const set = await ChallengeSetModel.create({
		categoryId: category._id,
		description: "Tour",
		enabled: true,
		name: "Act I",
		unlockAt,
	});
	await ChallengeModel.insertMany(
		STEPS.map(({ code, giant, name, points }) => ({
			filter: {
				maps: { any: [{ match: "exact", pattern: "mvm_decoy_Ambush" }] },
				...(code === "kill" && {
					target: { kind: "robot", ...(giant && { giant }) },
				}),
				v: 1,
			},
			lawModuleId: modules[codes.indexOf(code)]?._id,
			name,
			points,
			setId: set._id,
			unlockAt,
		}))
	);
});

beforeEach(async () => {
	await Promise.all([
		NovusWaveModel.deleteMany({}),
		UserChallengeModel.deleteMany({}),
		markers().deleteOne({ _id: TOUR_REPAIR_ID }),
	]);
});

/** A player with every step, at the points given by name. */
async function withSteps(had: Record<string, number> = {}) {
	const who = await player();
	const steps = await ChallengeModel.find({}, { name: 1, setId: 1 }).lean();
	await UserChallengeModel.insertMany(
		steps.map(({ _id, name, setId }) => ({
			challengeId: _id,
			progress: had[name] ?? 0,
			receivedAt: RECEIVED,
			setId,
			steamId: who.steamId,
			userId: who.userId,
		}))
	);
	return who;
}

const wave = (steamId: string, more: Record<string, unknown> = {}) =>
	NovusWaveModel.create({
		cash: 40,
		damage: 60_000,
		giantKills: 3,
		kills: 25,
		playedAt: PLAYED,
		popfile: "mvm_decoy_adv_ambush",
		steamId,
		time: 300,
		...more,
	});

async function progressOf({ userId }: Awaited<ReturnType<typeof player>>) {
	const [steps, rows] = await Promise.all([
		ChallengeModel.find({}, { name: 1 }).lean(),
		UserChallengeModel.find({ userId }).lean(),
	]);
	return Object.fromEntries(
		rows.map(({ challengeId, progress, status }) => [
			steps.find(({ _id }) => _id.equals(challengeId))?.name,
			[progress, status],
		])
	);
}

const NOTHING = { players: 0, raised: 0, skipped: 0 };

describe("the steps of the Tour of Destruction", () => {
	test("go up to what the waves prove, and what they can't prove stays", async () => {
		const who = await withSteps({ Robots: 10 });
		await wave(who.steamId);
		await wave(who.steamId, { popfile: "mvm_decoy_Ambush" });
		const dry = { players: 1, raised: 0, skipped: 0 };
		expect(await repairTourSteps({ apply: false, now: NOW })).toEqual(dry);
		expect((await progressOf(who)).Robots).toEqual([10, "active"]);

		expect(await repairTourSteps({ apply: true, now: NOW })).toEqual({
			players: 1,
			raised: 4,
			skipped: 0,
		});
		const after = {
			"Bomb Carriers": [0, "active"],
			"Complete Act I": [0, "active"],
			Credits: [80, "active"],
			Damage: [50_000, "completed"],
			Giants: [6, "active"],
			Headshots: [0, "active"],
			Robots: [50, "active"],
		};
		expect(await progressOf(who)).toEqual(after);
		// Set against the total, so a second time changes nothing.
		expect(await repairTourSteps({ apply: true, now: NOW })).toEqual(NOTHING);
		expect(await progressOf(who)).toEqual(after);
	});

	test("never go down, and other waves count for nothing", async () => {
		const had = { Credits: 90, Damage: 49_999, Giants: 9, Robots: 200 };
		const [ahead, other] = [await withSteps(had), await withSteps()];
		await wave(ahead.steamId, { damage: 500 });
		await Promise.all([
			wave(other.steamId, { popfile: "mvm_bigrock_exp_invasion" }),
			wave(other.steamId, { afk: true }),
			wave(other.steamId, { invalid: "skipped" }),
			// Begun before the player had the step, and not settled yet.
			wave(other.steamId, { playedAt: new Date(RECEIVED.getTime() + 60_000) }),
			wave(other.steamId, { playedAt: new Date(NOW.getTime() - 60_000) }),
		]);
		expect(await repairTourSteps({ apply: true, now: NOW })).toEqual(NOTHING);
		expect(await progressOf(ahead)).toMatchObject({
			Credits: [90, "active"],
			Damage: [49_999, "active"],
			Giants: [9, "active"],
			Robots: [200, "active"],
		});
		expect((await progressOf(other)).Robots).toEqual([0, "active"]);
	});

	test("are looked at until nothing is left to raise", async () => {
		const who = await withSteps();
		await wave(who.steamId);
		const once = (last: boolean) => repairTourStepsOnce({ last, now: NOW });
		expect(await once(true)).toMatchObject({ raised: 4 });
		expect(await once(false)).toEqual(NOTHING);
		expect(await once(true)).toEqual(NOTHING);
		expect(await once(true)).toBeNull();
	});
});
