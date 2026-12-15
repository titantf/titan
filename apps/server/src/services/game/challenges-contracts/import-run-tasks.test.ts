// Backfill of the legacy contract runs still open at cutover
// (./import-run-tasks.ts): the run each player held opens with the per-run
// tasks of its contract and the legacy progress from the archived
// `job_run_task`, the game shows it and carries on with it, closed or stale
// runs stay history, a second run changes nothing, and the undo closes
// exactly the runs it opened.
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_challenges-contracts?replicaSet=rs0 \
//      bun test src/services/game/challenges-contracts/import-run-tasks.test.ts
import { beforeEach, describe, expect, test } from "bun:test";

import {
	ContractModel,
	ContractRunModel,
	ContractTaskModel,
	GameContractMetaModel,
	GameContractSlotModel,
	LawModuleModel,
	mongoose,
	ProfileModel,
} from "@hype/db";
import { ContractsSectionSchema } from "@hype/game-contract";

import {
	A,
	B,
	counters,
	DAY,
	emit,
	join,
	sectionOf,
	seedModules,
	setupSuite,
	suite,
} from "./challenges-contracts.fixtures";
import {
	importLegacyOpenRuns,
	LEGACY_OPEN_RUNS_FILTER,
	LEGACY_RUN_TASKS,
	LEGACY_RUNS_SOURCE,
} from "./import-run-tasks";
import { undoLegacyOpenRuns } from "./import-run-tasks-undo";

setupSuite();

type Id = mongoose.Types.ObjectId;

/** A player with no hype profile. */
const C = "76561198000000002";
const D = "76561198000000003";

const archive = () => mongoose.connection.collection(LEGACY_RUN_TASKS);

beforeEach(async () => {
	await archive().deleteMany({});
});

/** The kill and damage LAW modules (seeded once per test). */
async function lawModules(): Promise<{ damage: Id; kill: Id }> {
	const found = await LawModuleModel.find(
		{ code: { $in: ["damage", "kill"] } },
		{ code: 1 }
	).lean();
	const byCode = new Map(found.map((m) => [m.code, m._id as Id]));
	const damage = byCode.get("damage");
	const kill = byCode.get("kill");
	return damage && kill ? { damage, kill } : await seedModules();
}

async function seedContract(enabled = true) {
	const modules = await lawModules();
	const contract = await ContractModel.create({
		description: "Clean up the streets",
		enabled,
		name: enabled ? "Street Sweeper" : "Retired",
	});
	await GameContractMetaModel.create({
		author: "Saxton Hale",
		contractId: contract._id,
		level: 3,
		scoreGoal: 0,
		timeLimitSeconds: 7 * 86_400,
	});
	const [damage, kills] = await ContractTaskModel.insertMany([
		{
			contractId: contract._id,
			data: { gamemode: "", map: "", parameters: "" },
			description: "Damage",
			goal: 500,
			legacyId: enabled ? 2 : 4,
			lawModuleId: modules.damage,
		},
		{
			contractId: contract._id,
			data: { gamemode: "", map: "pl_", parameters: "scout" },
			description: "Kills",
			filter: { map: "pl_" },
			goal: 5,
			legacyId: enabled ? 1 : 3,
			lawModuleId: modules.kill,
		},
	]);
	return {
		contractId: contract._id as Id,
		damage: damage?._id as Id,
		kills: kills?._id as Id,
	};
}

/** A `job_run` row as the migration imports it (closed, legacy status kept). */
async function legacyRun(
	legacyId: number,
	contractId: Id,
	steamId: string,
	status: number,
	acceptedAgoMs = DAY,
	extra: Record<string, unknown> = {}
): Promise<Id> {
	const _id = new mongoose.Types.ObjectId();
	await ContractRunModel.collection.insertOne({
		_id,
		acceptedAt: new Date(Date.now() - acceptedAgoMs),
		contractId,
		legacyExtra: { status },
		legacyId,
		score: 0,
		steamId,
		...extra,
	});
	return _id;
}

/** A `legacy_job_run_task` archive row with both refs resolved. */
const taskRow = (legacyId: number, jobUid: Id, taskId: Id, points: number) => ({
	jobUid,
	legacyId,
	legacyRefs: { jobUid: legacyId, taskId: legacyId },
	points,
	taskId,
	times: 0,
});

async function activeSection(steamId: string) {
	const snap = await suite.sim.snapshot(steamId, { sections: ["contracts"] });
	return ContractsSectionSchema.parse(sectionOf(snap, "contracts")).active;
}

describe("importLegacyOpenRuns", () => {
	test("the run a player held opens with its legacy progress, and the game carries on with it", async () => {
		const userId = await join(A);
		const { contractId, damage, kills } = await seedContract();
		const runId = await legacyRun(41, contractId, A, 0);
		await archive().insertMany([
			taskRow(1, runId, kills, 3),
			taskRow(2, runId, damage, 900),
			taskRow(3, runId, kills, 1), // a second row of the same task: the first counts
		]);

		// the dry run counts the same and writes nothing
		const preview = await importLegacyOpenRuns({ dryRun: true });
		expect(preview).toMatchObject({
			candidates: 1,
			dryRun: true,
			opened: 1,
			tasks: 2,
			tasksWithProgress: 2,
		});
		expect(await ContractTaskModel.countDocuments({ runId })).toBe(0);
		expect(await GameContractSlotModel.countDocuments({ userId })).toBe(0);
		expect(
			(await ContractRunModel.findById(runId).lean())?.status ?? null
		).toBeNull();

		const report = await importLegacyOpenRuns();
		expect(report).toMatchObject({
			candidates: 1,
			complete: 0,
			dryRun: false,
			opened: 1,
			tasks: 2,
			tasksWithProgress: 2,
			unmatchedRows: 0,
		});
		const run = await ContractRunModel.findById(runId).lean();
		expect(run).toMatchObject({ category: "job", status: "active", userId });
		const slot = await GameContractSlotModel.findOne({ userId }).lean();
		expect(String(slot?.runId)).toBe(String(runId));
		const tasks = await ContractTaskModel.find({ runId })
			.sort({ description: 1 })
			.lean();
		expect(tasks).toHaveLength(2);
		// progress capped at the goal; the template fields are copied
		expect(tasks[0]).toMatchObject({
			contractId,
			data: { templateId: String(damage) },
			goal: 500,
			progress: 500,
		});
		expect(tasks[1]).toMatchObject({
			contractId,
			data: { map: "pl_", parameters: "scout", templateId: String(kills) },
			filter: { map: "pl_" },
			goal: 5,
			progress: 3,
		});
		expect(tasks.every((t) => t.legacyId === undefined)).toBe(true);

		const active = await activeSection(A);
		expect(active).toMatchObject({
			name: "Street Sweeper",
			runId: String(runId),
			status: "active",
		});
		expect(active?.tasks.map((t) => [t.name, t.progress, t.goal])).toEqual([
			["Damage", 500, 500],
			["Kills", 3, 5],
		]);
		// the legacy accept time keeps the legacy deadline
		expect(active?.acceptedAt).toBe(
			Math.floor((run?.acceptedAt?.getTime() ?? 0) / 1000)
		);

		const killsTask = active?.tasks.find((t) => t.name === "Kills");
		counters(A, { [`contract:${runId}:${killsTask?.id}`]: 2 });
		await suite.sim.flush();
		expect((await activeSection(A))?.status).toBe("complete");
	});

	test("a run complete in legacy opens complete and can be turned in", async () => {
		await join(A);
		const { contractId, damage, kills } = await seedContract();
		const completedAt = new Date(Date.now() - 3_600_000);
		const runId = await legacyRun(42, contractId, A, 1, DAY, { completedAt });
		await archive().insertMany([
			taskRow(4, runId, kills, 5),
			taskRow(5, runId, damage, 500),
		]);

		const report = await importLegacyOpenRuns();
		expect(report).toMatchObject({ complete: 1, opened: 1, tasks: 2 });
		expect((await activeSection(A))?.status).toBe("complete");
		const turnIn = await emit(
			"contracts.turnIn",
			A,
			{ runId: String(runId) },
			true
		);
		expect(turnIn.result?.status).toBe("applied");
		const run = await ContractRunModel.findById(runId).lean();
		expect(run?.status).toBe("rewarded");
		expect(run?.completedAt).toEqual(completedAt);
		expect(await activeSection(A)).toBeNull();
	});

	test("closed, stale, disabled, unknown-player and older runs stay history", async () => {
		await join(A);
		await join(B);
		// a third join() leaves no profile in this suite; the import only
		// reads the profile, so D gets one directly
		await ProfileModel.create({
			steamId: D,
			userId: new mongoose.Types.ObjectId(),
		});
		const { contractId, kills } = await seedContract();
		const retired = await seedContract(false);
		const rewarded = await legacyRun(50, contractId, A, 2);
		const stale = await legacyRun(51, contractId, B, 0, 30 * DAY);
		const disabled = await legacyRun(52, retired.contractId, D, 1);
		const noProfile = await legacyRun(53, contractId, C, 0);
		const older = await legacyRun(54, contractId, A, 0, 2 * DAY);
		const newest = await legacyRun(55, contractId, A, 0);
		await archive().insertMany([
			taskRow(6, stale, kills, 2),
			taskRow(7, older, kills, 4),
			taskRow(8, newest, retired.kills, 1), // not a task of the run's contract
		]);

		const report = await importLegacyOpenRuns();
		expect(report).toEqual({
			candidates: 5,
			complete: 0,
			dryRun: false,
			opened: 1,
			skipped: {
				contract: 1,
				expired: 1,
				hasOpenRun: 0,
				incomplete: 0,
				noTasks: 0,
				noUser: 1,
				older: 1,
			},
			tasks: 2,
			tasksWithProgress: 0,
			unmatchedRows: 1,
		});
		const left = await ContractRunModel.find({
			_id: { $in: [rewarded, stale, disabled, noProfile, older] },
		}).lean();
		expect(left).toHaveLength(5);
		for (const run of left) {
			expect(run.status ?? null).toBeNull();
			expect(run.userId ?? null).toBeNull();
		}
		expect(
			await ContractTaskModel.countDocuments({
				runId: { $in: [rewarded, stale, disabled, noProfile, older] },
			})
		).toBe(0);
		expect((await ContractRunModel.findById(newest).lean())?.status).toBe(
			"active"
		);
	});

	test("a player who already holds a hype run keeps it", async () => {
		const userId = await join(A);
		const { contractId } = await seedContract();
		const live = await ContractRunModel.create({
			acceptedAt: new Date(),
			category: "job",
			contractId,
			status: "active",
			steamId: A,
			userId,
		});
		const legacy = await legacyRun(60, contractId, A, 0);

		const report = await importLegacyOpenRuns();
		expect(report.opened).toBe(0);
		expect(report.skipped.hasOpenRun).toBe(1);
		expect((await ContractRunModel.findById(legacy).lean())?.status).toBe(
			undefined
		);
		expect((await activeSection(A))?.runId).toBe(String(live._id));
	});

	test("a second run opens nothing and changes nothing", async () => {
		await join(A);
		const { contractId, kills } = await seedContract();
		const runId = await legacyRun(70, contractId, A, 0);
		await archive().insertMany([taskRow(9, runId, kills, 2)]);
		await importLegacyOpenRuns();
		const before = await ContractTaskModel.find({ runId })
			.sort({ _id: 1 })
			.lean();
		expect(
			await ContractRunModel.collection.countDocuments(LEGACY_OPEN_RUNS_FILTER)
		).toBe(0);

		const second = await importLegacyOpenRuns();
		expect(second).toMatchObject({ candidates: 0, opened: 0, tasks: 0 });
		expect(
			await ContractTaskModel.find({ runId }).sort({ _id: 1 }).lean()
		).toEqual(before);
	});

	test("the 9 Dec import shape: accept time, completion and player from legacyExtra", async () => {
		const userId = await join(A);
		const { contractId, kills } = await seedContract();
		const accepted = Math.floor((Date.now() - DAY) / 1000);
		const completed = accepted + 3600;
		const _id = new mongoose.Types.ObjectId();
		await ContractRunModel.collection.insertOne({
			_id,
			contractId,
			legacyExtra: {
				accepted,
				completed: String(completed),
				status: 1,
				// Steam3 form of A
				steamid: `[U:1:${BigInt(A) - 76_561_197_960_265_728n}]`,
			},
			legacyId: 80,
			score: 0,
		});
		await archive().insertMany([taskRow(10, _id, kills, 5)]);

		const report = await importLegacyOpenRuns();
		expect(report).toMatchObject({ complete: 1, opened: 1, tasks: 2 });
		expect(report.skipped.incomplete).toBe(0);
		const run = await ContractRunModel.findById(_id).lean();
		expect(run).toMatchObject({
			acceptedAt: new Date(accepted * 1000),
			completedAt: new Date(completed * 1000),
			status: "complete",
			steamId: A,
			userId,
		});
		expect((await activeSection(A))?.runId).toBe(String(_id));
	});

	test("undo closes exactly the runs it opened; a dry undo writes nothing", async () => {
		const a = await join(A);
		const b = await join(B);
		const { contractId, kills } = await seedContract();
		const runA = await legacyRun(90, contractId, A, 0);
		const runB = await legacyRun(91, contractId, B, 0);
		const history = await legacyRun(92, contractId, A, 2);
		await archive().insertMany([taskRow(11, runA, kills, 2)]);
		expect(await importLegacyOpenRuns()).toMatchObject({ opened: 2 });
		expect(
			await ContractRunModel.collection.countDocuments({
				importSource: LEGACY_RUNS_SOURCE,
			})
		).toBe(2);
		// B turned his run in since: the undo keeps it
		await ContractRunModel.updateOne({ _id: runB }, { status: "rewarded" });
		const before = await ContractTaskModel.countDocuments({});

		const dry = await undoLegacyOpenRuns({ dryRun: true });
		expect(dry).toEqual({ closed: 1, dryRun: true, finished: 1, tasks: 2 });
		expect(await ContractTaskModel.countDocuments({})).toBe(before);
		expect((await ContractRunModel.findById(runA).lean())?.status).toBe(
			"active"
		);

		const undo = await undoLegacyOpenRuns();
		expect(undo).toEqual({ closed: 1, dryRun: false, finished: 1, tasks: 2 });
		const closed = await ContractRunModel.collection.findOne({ _id: runA });
		expect(closed?.status ?? null).toBeNull();
		expect(closed?.userId ?? null).toBeNull();
		expect(closed?.importSource).toBeUndefined();
		expect(await ContractTaskModel.countDocuments({ runId: runA })).toBe(0);
		expect(
			(await GameContractSlotModel.findOne({ userId: a }).lean())?.runId ?? null
		).toBeNull();
		expect(await activeSection(A)).toBeNull();
		// the run B finished and the legacy history stay
		expect((await ContractRunModel.findById(runB).lean())?.status).toBe(
			"rewarded"
		);
		expect(
			String((await GameContractSlotModel.findOne({ userId: b }).lean())?.runId)
		).toBe(String(runB));
		expect(
			(await ContractRunModel.findById(history).lean())?.status ?? null
		).toBeNull();

		// a second undo closes nothing; the import opens the run again
		expect(await undoLegacyOpenRuns()).toMatchObject({ closed: 0, tasks: 0 });
		expect(await importLegacyOpenRuns()).toMatchObject({
			candidates: 1,
			opened: 1,
		});
	});
});
