// The job pool seed (#853): written once, every rule readable, a day's worth of
// jobs on the board at once, no season tag, and staff edits left alone.
import {
	afterAll,
	beforeAll,
	beforeEach,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	ContractModel,
	ContractOfferModel,
	ContractTaskModel,
	GameContractMetaModel,
	GameContractRewardModel,
	LawModuleModel,
	mongoose,
	StoreItemModel,
} from "@hype/db";
import { isUnreadableFilter, type LawFilter } from "@hype/game-contract";

import { seedJobPoolJob } from "../../../../jobs/pkg-job-pool";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../../testing/db";
import { TURNS_PER_DAY } from "../../../progression/contract-rotation";
import { ARCADE_SIDE_CONTRACTS } from "../arcade-contracts-data";
import { RANK_CONTRACTS } from "../rank-contracts-data";
import { SIDE_CONTRACTS } from "../side-contracts-data";
import { GUILD_JOBS, POOL_JOBS } from "./index";
import { NEW_MACHINE_ATTACKS_JOBS } from "./machine-attacks-jobs";
import { JOB_POOL_MIGRATION_ID } from "./seed";

setDefaultTimeout(120_000);

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
});

beforeEach(async () => {
	await clearTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

const ALL = [...POOL_JOBS, ...GUILD_JOBS];

const run = async () =>
	(await seedJobPoolJob.run({
		alert: () => Promise.resolve(),
		log: () => undefined,
		name: "seed-job-pool",
		signal: new AbortController().signal,
		startedAt: new Date(),
		trigger: "manual",
	})) as {
		created?: number;
		done: boolean;
		skipped?: unknown[];
		stocked: number;
	};

const needs = async (skip?: string) => {
	await StoreItemModel.insertMany([
		{ legacyId: 2301, name: "Credits", quality: "Mythic", type: "Display" },
		{ legacyId: 2302, name: "XP", quality: "Mythic", type: "Display" },
	]);
	const codes = [
		...new Set(ALL.flatMap((job) => job.tasks.map((t) => t.module))),
	].filter((code) => code !== skip);
	await LawModuleModel.insertMany(codes.map((code) => ({ code })));
};

test("no job shares its name with a contract the board already has", () => {
	const names = new Set(
		[...SIDE_CONTRACTS, ...ARCADE_SIDE_CONTRACTS, ...RANK_CONTRACTS].map(
			(c) => c.name
		)
	);
	expect(ALL.filter((job) => names.has(job.name))).toEqual([]);
});

test("writes every job once, shows a day's worth, and tags none for a season", async () => {
	await needs();
	const first = await run();
	expect(first).toMatchObject({ created: ALL.length, done: true, skipped: [] });

	expect(await ContractModel.countDocuments({ origin: "pool" })).toBe(
		POOL_JOBS.length
	);
	const guild = await ContractModel.find({ origin: "guild" }).lean();
	expect(guild).toHaveLength(GUILD_JOBS.length);
	expect(
		await ContractModel.countDocuments({ season: { $nin: [null, ""] } })
	).toBe(0);
	expect(await GameContractMetaModel.countDocuments({})).toBe(ALL.length);
	expect(await GameContractRewardModel.countDocuments({})).toBe(ALL.length * 2);

	// Every rule was read in full: an unreadable one never counts (#776).
	const tasks = await ContractTaskModel.find({ runId: null }).lean();
	expect(tasks).toHaveLength(ALL.reduce((n, job) => n + job.tasks.length, 0));
	for (const t of tasks) {
		expect(t.filter, t.description).toBeTruthy();
		expect(isUnreadableFilter(t.filter as LawFilter), t.description).toBe(
			false
		);
	}

	const offered = await ContractOfferModel.distinct("contractId");
	expect(offered).toHaveLength(TURNS_PER_DAY.job);
	const guildIds = new Set(guild.map((c) => String(c._id)));
	expect(offered.some((id) => guildIds.has(String(id)))).toBe(false);

	expect(await run()).toEqual({ done: true, stocked: 0 });
	expect(await ContractModel.countDocuments({})).toBe(ALL.length);
});

test("waits for a missing goal code and leaves staff edits alone", async () => {
	await needs("heal");
	const [taken] = POOL_JOBS;
	await ContractModel.create({ enabled: false, name: taken?.name });
	const first = await run();
	expect(first.done).toBe(false);
	expect(first.skipped?.length).toBeGreaterThan(0);

	await LawModuleModel.create({ code: "heal" });
	expect((await run()).done).toBe(true);
	expect(await ContractModel.countDocuments({})).toBe(ALL.length);
	const mine = await ContractModel.find({ name: taken?.name }).lean();
	expect(mine.map((c) => c.enabled)).toEqual([false]);
});

test("a pool written before #1482 gets the Machine Attacks jobs, once", async () => {
	await needs();
	await mongoose.connection
		.collection<{ _id: string }>("data_migrations")
		.insertOne({ _id: JOB_POOL_MIGRATION_ID });
	expect(await run()).toMatchObject({
		created: NEW_MACHINE_ATTACKS_JOBS.length,
		done: true,
		skipped: [],
	});
	// Staff delete one: it stays gone.
	await ContractModel.deleteOne({ name: NEW_MACHINE_ATTACKS_JOBS[0]?.name });
	expect(await run()).toEqual({ done: true, stocked: 0 });
	expect(await ContractModel.countDocuments({})).toBe(
		NEW_MACHINE_ATTACKS_JOBS.length - 1
	);
});
