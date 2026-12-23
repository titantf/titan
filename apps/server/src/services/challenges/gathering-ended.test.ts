// The 2026 Gathering is over (#1495): its jobs leave the board and stay off,
// its pack gets its own end date back, and what players hold or finished stays.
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
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeSetModel,
	ContractModel,
	ContractOfferModel,
	ContractRunModel,
	ContractTaskModel,
	LawModuleModel,
	mongoose,
	StoreItemModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { restockContracts } from "../progression/contracts";
import { GATHERING_2026_PACK_ID } from "./event-packs";
import {
	endGatheringOnce,
	GATHERING_ENDED_MIGRATION_ID,
} from "./gathering-ended";
import { convertEndedThemes } from "./theme-jobs";
import { UNLOCK_PAST_MIGRATION_ID } from "./unlock-past";

setDefaultTimeout(60_000);

const NOW = new Date("2026-12-23T00:00:00Z");
const ENDED = new Date("2026-12-20T14:00:00Z");
const PACK = new mongoose.Types.ObjectId(GATHERING_2026_PACK_ID);
const NAMES = ["Coal for the Naughty", "Home for the Holidays"];

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
	await ContractModel.init();
});

beforeEach(async () => {
	await clearTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

const migrations = () =>
	mongoose.connection.collection<{ _id: string; [key: string]: unknown }>(
		"data_migrations"
	);

/** The pack without an end date, its challenges as jobs, and one other job. */
async function seed() {
	const [module, category] = await Promise.all([
		LawModuleModel.create({ code: "kill" }),
		ChallengeCategoryModel.create({ enabled: true, name: "Events" }),
		StoreItemModel.insertMany([
			{ legacyId: 2301, name: "Credits", quality: "Mythic", type: "Display" },
			{ legacyId: 2302, name: "XP", quality: "Mythic", type: "Display" },
		]),
	]);
	await ChallengeSetModel.create({
		_id: PACK,
		categoryId: category._id,
		enabled: true,
		expiresAt: null,
		name: "Titan.TF 2026 Gathering",
	});
	const challenges = await ChallengeModel.insertMany(
		NAMES.map((name) => ({
			lawModuleId: module._id,
			name,
			points: 20,
			setId: PACK,
		}))
	);
	const jobs = await ContractModel.insertMany([
		...challenges.map((c) => ({
			name: c.name,
			origin: "theme" as const,
			sourceChallengeId: c._id,
		})),
		{ name: "Another job", origin: "pool" as const },
	]);
	const expiresAt = new Date(NOW.getTime() + 86_400_000);
	await ContractOfferModel.insertMany(
		jobs.map((job) => ({ contractId: job._id, expiresAt }))
	);
	await ContractTaskModel.insertMany(
		jobs.map((job) => ({
			contractId: job._id,
			goal: 20,
			lawModuleId: module._id,
		}))
	);
	await migrations().insertOne({
		_id: UNLOCK_PAST_MIGRATION_ID,
		unexpired: [{ expiresAt: ENDED, id: GATHERING_2026_PACK_ID }],
	});
	return jobs;
}

const packEnd = async () =>
	(await ChallengeSetModel.findById(PACK).lean())?.expiresAt;

describe("the 2026 Gathering is over", () => {
	test("its jobs are off, the pack has ended, and a second run does nothing", async () => {
		await seed();
		const result = await endGatheringOnce(NOW);
		expect(result?.jobs.map((job) => job.name).sort()).toEqual(NAMES);
		expect(result?.offers).toBe(2);
		expect(await packEnd()).toEqual(ENDED);
		expect(
			(await ContractModel.find({ enabled: true }).lean()).map((c) => c.name)
		).toEqual(["Another job"]);
		expect(await ContractModel.countDocuments({})).toBe(3);

		const marker = await migrations().findOne({
			_id: GATHERING_ENDED_MIGRATION_ID,
		});
		expect(marker).toMatchObject({
			jobs: result?.jobs,
			pack: { after: ENDED, before: null },
		});
		expect(await endGatheringOnce(NOW)).toBeNull();
	});

	test("the hourly step does not make them jobs again", async () => {
		await seed();
		await ContractModel.deleteMany({ origin: "theme" });
		await endGatheringOnce(NOW);
		expect((await convertEndedThemes(NOW)).created).toEqual([]);
	});

	test("a job a player holds or finished stays after a restock", async () => {
		const [held, finished, other] = await seed();
		const runs = await ContractRunModel.insertMany([
			{ contractId: held?._id, status: "active" },
			{ contractId: finished?._id, status: "rewarded" },
		]);
		await ContractTaskModel.create({
			contractId: held?._id,
			goal: 20,
			progress: 7,
			runId: runs[0]?._id,
		});
		await endGatheringOnce(NOW);
		await restockContracts({ now: NOW });
		expect(await ContractRunModel.countDocuments({})).toBe(2);
		expect(
			await ContractTaskModel.countDocuments({ runId: runs[0]?._id })
		).toBe(1);
		const offered = await ContractOfferModel.distinct("contractId");
		expect(offered.map(String)).toEqual([String(other?._id)]);
	});

	test("an end date staff set stays", async () => {
		await seed();
		const own = new Date("2026-12-21T00:00:00Z");
		await ChallengeSetModel.updateOne({ _id: PACK }, { expiresAt: own });
		await endGatheringOnce(NOW);
		expect(await packEnd()).toEqual(own);
	});
});
