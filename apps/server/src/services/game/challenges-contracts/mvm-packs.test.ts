// Machine Attacks and 30 Waves as normal challenge packs (#1482): the sets are
// made from the mission catalogue and hidden with their mission, a goal a game
// server reports counts as one step and pays once, and what was finished in
// the old checklist carries over without being paid again. Hellburg (#1856)
// pays a title with its last goal.
import { beforeEach, describe, expect, test } from "bun:test";

import {
	ChallengeModel,
	ChallengeRewardModel,
	ChallengeSetModel,
	ChallengeSetRewardModel,
	ContractOfferModel,
	ContractRunModel,
	ContractTaskModel,
	GameMvmChallengeModel,
	InventoryItemModel,
	ProfileModel,
	StoreItemModel,
	TitleGrantModel,
	UserChallengeModel,
} from "@hype/db";
import {
	ChallengesSectionSchema,
	MVM_CHALLENGE_PACKS,
	WAVE30_ADVENTURES,
} from "@hype/game-contract";

import { startLiveSets } from "../../challenges/auto-start";
import { MVM_STEP } from "../../challenges/mode-modules";
import { carryOverMvmChallenges } from "../../challenges/mvm-carry-over";
import { ensureMvmPacks } from "../../challenges/mvm-packs";
import {
	EPISODE_BONUS,
	HELLBURG_BONUS,
	MVM_SETS,
	MVM_STEP_XP,
} from "../../challenges/mvm-packs-data";
import { restockContracts } from "../../progression/contracts";
import {
	A,
	B,
	emit,
	type Id,
	join,
	sectionOf,
	seedStore,
	setupSuite,
	suite,
} from "./challenges-contracts.fixtures";
import { rewardItemIds, writeJob } from "./job-pool/write-job";

setupSuite();
beforeEach(async () => {
	await seedStore();
});

const everything = () => true;
const nothing = () => false;
const ALL_KEYS = MVM_SETS.map((s) => s.key);

const setOf = async (seasonKey: string) => {
	const set = await ChallengeSetModel.findOne({ seasonKey }).lean();
	if (!set) {
		throw new Error(`no set ${seasonKey}`);
	}
	return set;
};

const stepOf = async (stepKey: string) => {
	const step = await ChallengeModel.findOne({ stepKey }).lean();
	if (!step) {
		throw new Error(`no step ${stepKey}`);
	}
	return step;
};

const xpOf = async (steamId: string) =>
	(await ProfileModel.findOne({ steamId }, { score: 1 }).lean())?.score ?? 0;

const statusOf = async (userId: Id, stepKey: string) => {
	const { _id } = await stepOf(stepKey);
	const row = await UserChallengeModel.findOne({
		challengeId: _id,
		userId,
	}).lean();
	return row?.status ?? null;
};

/** The game server reports a goal; the event's result. */
async function report(stepKey: string, players: string[]) {
	const [pack, mission, challenge] = stepKey.split("/");
	const row = suite.sim.emit("mvm.challenge.complete", null, {
		challenge,
		map: "mvm_ma_ep1_3_v4",
		mission,
		pack,
		players,
	});
	const out = await suite.sim.flush();
	return out.results.get(suite.sim.eventId(row.seq));
}

/** Player A or B, on the server and seen in its heartbeat. */
async function enter(steamId: string): Promise<Id> {
	const userId = await join(steamId);
	await suite.sim.heartbeat();
	await suite.sim.drain();
	return userId;
}

const oldRow = (userId: Id, steamId: string, challenge: string) =>
	GameMvmChallengeModel.create({
		challenge,
		count: 3,
		firstAt: new Date("2026-12-10T12:00:00Z"),
		lastAt: new Date("2026-12-20T12:00:00Z"),
		mission: "ep1",
		pack: "ma",
		steamId,
		userId,
	});

describe("the packs", () => {
	test("are made once, a normal and a hard set per episode, with their rewards", async () => {
		const made = await ensureMvmPacks(new Date(), everything);
		expect(made).toMatchObject({ addedSteps: 0, missing: [], parked: [] });
		expect(made.created).toEqual(ALL_KEYS);
		expect(await ensureMvmPacks(new Date(), everything)).toMatchObject({
			addedSteps: 0,
			created: [],
			parked: [],
			unparked: [],
		});

		const goals = Object.values(MVM_CHALLENGE_PACKS).flatMap((pack) =>
			Object.values(pack.missions).flatMap((m) => Object.keys(m.challenges))
		);
		expect(await ChallengeModel.countDocuments({})).toBe(goals.length);
		expect(await ChallengeRewardModel.countDocuments({})).toBe(goals.length);

		const normal = await setOf("ma-ep1");
		expect(normal).toMatchObject({
			enabled: true,
			name: "Ep 1: Machine Attacks",
			rewardRequirement: 0,
		});
		const steps = await ChallengeModel.find({ setId: normal._id }).lean();
		expect(steps.map((s) => s.stepKey).sort()).toEqual([
			"ma/ep1/finish",
			"ma/ep1/giant_boss",
			"ma/ep1/sewer_route",
		]);
		// The hard goals pay one by one and never hold the bonus back.
		const hard = await setOf("ma-ep1-hard");
		expect(hard.rewardRequirement).toBe(-1);
		expect(
			await ChallengeSetRewardModel.countDocuments({ setId: hard._id })
		).toBe(0);
	});

	test("nothing is made while the shop has no XP or Gems item", async () => {
		await ensureMvmPacks(new Date(), everything);
		await ChallengeSetModel.deleteMany({});
		await StoreItemModel.deleteOne({ legacyId: 2303 });
		const out = await ensureMvmPacks(new Date(), everything);
		expect(out).toMatchObject({ created: [], missing: ["2303"] });
	});

	test("a set leaves the list with its mission and comes back with it", async () => {
		await ensureMvmPacks(new Date(), everything);
		const out = await ensureMvmPacks(
			new Date(),
			(m) => m.name !== "Machine Attacks"
		);
		expect(out.parked).toEqual(["ma-ep1", "ma-ep1-hard"]);
		expect((await setOf("ma-ep1")).enabled).toBe(false);
		expect((await setOf("ma-ep2")).enabled).toBe(true);

		const back = await ensureMvmPacks(new Date(), everything);
		expect(back.unparked).toEqual(["ma-ep1", "ma-ep1-hard"]);
		expect(await setOf("ma-ep1")).toMatchObject({
			enabled: true,
			parkedAt: null,
		});
	});

	test("a set whose mission is out of play is made hidden", async () => {
		await ensureMvmPacks(new Date(), nothing);
		expect(await ChallengeSetModel.countDocuments({ enabled: true })).toBe(0);
		expect((await ensureMvmPacks(new Date(), everything)).unparked).toEqual(
			ALL_KEYS
		);
	});

	test("a set staff switched off stays off", async () => {
		await ensureMvmPacks(new Date(), everything);
		await ChallengeSetModel.updateOne(
			{ seasonKey: "ma-ep2" },
			{ $set: { enabled: false } }
		);
		expect((await ensureMvmPacks(new Date(), everything)).unparked).toEqual([]);
		expect((await setOf("ma-ep2")).enabled).toBe(false);
	});
});

describe("mvm.challenge.complete", () => {
	test("counts one step for each player and pays it once", async () => {
		await ensureMvmPacks(new Date(), everything);
		const [a, b] = [await enter(A), await enter(B)];
		await startLiveSets();
		const snap = await suite.sim.snapshot(A, { sections: ["challenges"] });
		const { items } = ChallengesSectionSchema.parse(
			sectionOf(snap, "challenges")
		);
		expect(items.some((i) => i.module === MVM_STEP)).toBe(true);
		// The game names the mission next to a goal of one mission (#3760).
		const shared = String((await setOf("wave30-milestones"))._id);
		expect(items.some((i) => i.mission)).toBe(true);
		expect(
			items.filter((i) => Boolean(i.mission) === (i.setId === shared))
		).toEqual([]);

		const first = await report("ma/ep1/giant_boss", [A, B]);
		expect(first).toMatchObject({
			result: { first: [A, B] },
			status: "applied",
		});
		expect(await statusOf(a, "ma/ep1/giant_boss")).toBe("completed");
		expect(await statusOf(b, "ma/ep1/giant_boss")).toBe("completed");
		expect(await statusOf(a, "ma/ep1/finish")).toBe("active");
		expect(await xpOf(A)).toBe(MVM_STEP_XP.normal);

		// The next run of the episode pays nothing.
		const again = await report("ma/ep1/giant_boss", [A, B]);
		expect(again).toMatchObject({ result: { first: [] }, status: "applied" });
		expect(await xpOf(A)).toBe(MVM_STEP_XP.normal);
	});

	test("the last ordinary step pays the episode's bonus without the hard ones", async () => {
		await ensureMvmPacks(new Date(), everything);
		await enter(A);
		await report("ma/ep1/giant_boss", [A]);
		await report("ma/ep1/sewer_route", [A]);
		await report("ma/ep1/finish", [A]);
		expect(await xpOf(A)).toBe(3 * MVM_STEP_XP.normal + EPISODE_BONUS.xp);
		const profile = await ProfileModel.findOne({ steamId: A }).lean();
		expect(profile?.gems).toBe(EPISODE_BONUS.gems);
	});

	test("the last Hellburg goal pays the bonus and its title, once", async () => {
		await ensureMvmPacks(new Date(), everything);
		const userId = await enter(A);
		const set = MVM_SETS.find((s) => s.key === "hellburg-nor_default");
		const steps = set?.steps ?? [];
		const xp = MVM_STEP_XP;
		expect(steps.map((step) => step.xp).sort((a, b) => a - b)).toEqual([
			...[xp.normal, xp.normal, xp.normal],
			...[xp.hard, xp.hard, xp.hard],
			...[xp.win, xp.win],
		]);
		const { key } = HELLBURG_BONUS.title;
		const titles = async () => {
			const item = await StoreItemModel.findOne({ titleKey: key }).lean();
			expect(item?.name).toBe(`Title: ${HELLBURG_BONUS.title.text}`);
			return [
				await TitleGrantModel.countDocuments({ key, removedAt: null, userId }),
				await InventoryItemModel.countDocuments({ itemId: item?._id, userId }),
			];
		};
		for (const step of steps) {
			// biome-ignore lint/performance/noAwaitInLoops: one goal after the other
			expect(await titles()).toEqual([0, 0]);
			await report(step.key, [A]);
		}
		expect(await titles()).toEqual([1, 1]);
		const all = 3 * xp.normal + 3 * xp.hard + 2 * xp.win + HELLBURG_BONUS.xp;
		expect(await xpOf(A)).toBe(all);
		const profile = await ProfileModel.findOne({ steamId: A }).lean();
		expect(profile?.gems).toBe(HELLBURG_BONUS.gems);

		// Winning the mission again pays nothing.
		await report("hellburg/nor_default/out_of_hell", [A]);
		expect(await titles()).toEqual([1, 1]);
		expect(await xpOf(A)).toBe(all);
	});

	test("the fifth Adventure finish also completes the milestone", async () => {
		await ensureMvmPacks(new Date(), everything);
		const userId = await enter(A);
		const milestone = "wave30/milestones/all_adventures";
		for (const mission of WAVE30_ADVENTURES) {
			// biome-ignore lint/performance/noAwaitInLoops: one mission after the other
			expect(await statusOf(userId, milestone)).not.toBe("completed");
			await report(`wave30/${mission}/finish`, [A]);
		}
		expect(await statusOf(userId, milestone)).toBe("completed");
		expect(await xpOf(A)).toBe(
			WAVE30_ADVENTURES.length * MVM_STEP_XP.hard + MVM_STEP_XP.win
		);
	});

	test("goals the catalogue lacks and server-side ones are rejected", async () => {
		await ensureMvmPacks(new Date(), everything);
		await enter(A);
		for (const key of ["ma/ep1/nope", "wave30/milestones/all_adventures"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one event after the other
			expect(await report(key, [A])).toMatchObject({
				code: "UNKNOWN_CHALLENGE",
				status: "rejected",
			});
		}
	});

	test("a set staff switched off counts nothing", async () => {
		await ensureMvmPacks(new Date(), everything);
		const userId = await enter(A);
		await ChallengeSetModel.updateOne(
			{ seasonKey: "ma-ep1" },
			{ $set: { enabled: false } }
		);
		expect(await report("ma/ep1/finish", [A])).toMatchObject({
			result: { first: [] },
			status: "applied",
		});
		expect(await statusOf(userId, "ma/ep1/finish")).toBeNull();
	});
});

describe("a held contract with an episode's goals (#1627)", () => {
	const STEPS = ["ma/ep1/finish", "ma/ep1/giant_boss", "ma/ep1/sewer_route"];

	/** Player A holds a contract that asks for the goals of Episode 1. */
	async function takeEpisode(): Promise<Id> {
		const [items, step] = await Promise.all([
			rewardItemIds(),
			ChallengeModel.findOne({ stepKey: STEPS[0] }).lean(),
		]);
		if (!(items && step?.lawModuleId)) {
			throw new Error("no reward items or no step");
		}
		const { lawModuleId } = step;
		const contractId = await writeJob(
			{
				description: "",
				level: 2,
				name: "Episode 1",
				origin: "pool",
				rewards: { credits: 5, xp: 2500 },
				tasks: STEPS.map((description) => ({
					description,
					filter: { v: 1 },
					gamemode: "",
					goal: 1,
					lawModuleId,
					map: "",
					parameters: "",
				})),
				timeLimitSeconds: 172_800,
			},
			items
		);
		await Promise.all(
			STEPS.map((stepKey) =>
				ContractTaskModel.updateOne(
					{ contractId, description: stepKey },
					{ $set: { "data.stepKey": stepKey } }
				)
			)
		);
		await restockContracts({ contractIds: [contractId] });
		const offer = await ContractOfferModel.findOne({ contractId }).lean();
		const taken = await emit(
			"contracts.accept",
			A,
			{ contractId: String(contractId), offerId: String(offer?._id) },
			true
		);
		expect(taken.result?.status).toBe("applied");
		const run = await ContractRunModel.findOne({}).lean();
		if (!run) {
			throw new Error("no run");
		}
		return run._id;
	}

	const statusOfRun = async (runId: Id) =>
		(await ContractRunModel.findById(runId).lean())?.status;
	const progressOf = async (runId: Id, stepKey: string) =>
		(await ContractTaskModel.findOne({ "data.stepKey": stepKey, runId }).lean())
			?.progress;

	test("counts the server's goals next to the campaign, also ones done before", async () => {
		await ensureMvmPacks(new Date(), everything);
		const userId = await enter(A);
		await enter(B);
		// Done before the contract was taken: the campaign pays it once.
		await report("ma/ep1/giant_boss", [A]);
		const paid = await xpOf(A);
		const runId = await takeEpisode();
		expect(await progressOf(runId, "ma/ep1/giant_boss")).toBe(0);

		await report("ma/ep1/giant_boss", [A, B]);
		expect(await progressOf(runId, "ma/ep1/giant_boss")).toBe(1);
		expect(await xpOf(A)).toBe(paid);

		// Another episode's goals and the hard ones are not this contract's.
		await report("ma/ep2/finish", [A]);
		expect(await progressOf(runId, "ma/ep1/finish")).toBe(0);

		await report("ma/ep1/sewer_route", [A]);
		expect(await statusOfRun(runId)).toBe("active");
		await report("ma/ep1/finish", [A]);
		expect(await statusOfRun(runId)).toBe("complete");
		expect(await statusOf(userId, "ma/ep1/finish")).toBe("completed");
		// Player B holds no contract, and none was made up for them.
		expect(await ContractRunModel.countDocuments({})).toBe(1);
	});

	test("still counts while staff have the pack switched off", async () => {
		await ensureMvmPacks(new Date(), everything);
		await enter(A);
		const runId = await takeEpisode();
		await ChallengeSetModel.updateOne(
			{ seasonKey: "ma-ep1" },
			{ $set: { enabled: false } }
		);
		await report("ma/ep1/finish", [A]);
		expect(await progressOf(runId, "ma/ep1/finish")).toBe(1);
	});
});

describe("the carry-over", () => {
	test("finished goals are done in the new packs, unpaid, and it can run again", async () => {
		const [a, b] = [await enter(A), await enter(B)];
		await oldRow(a, A, "blade_bearers");
		await oldRow(b, B, "blade_bearers");
		// Before the packs exist, every row waits.
		expect(await carryOverMvmChallenges()).toEqual({
			already: 0,
			moved: 0,
			rows: 2,
			unknown: 2,
		});

		await ensureMvmPacks(new Date(), everything);
		await startLiveSets();
		expect(await carryOverMvmChallenges()).toEqual({
			already: 0,
			moved: 2,
			rows: 2,
			unknown: 0,
		});
		const { _id } = await stepOf("ma/ep1/blade_bearers");
		expect(
			await UserChallengeModel.findOne({ challengeId: _id, userId: a }).lean()
		).toMatchObject({
			completedAt: new Date("2026-12-10T12:00:00Z"),
			progress: 1,
			status: "completed",
		});
		expect(await xpOf(A)).toBe(0);
		// The old rows are kept, and none is taken twice.
		expect(await GameMvmChallengeModel.countDocuments({})).toBe(2);
		expect((await carryOverMvmChallenges()).rows).toBe(0);
		expect(await report("ma/ep1/blade_bearers", [A])).toMatchObject({
			result: { first: [] },
		});
		expect(await xpOf(A)).toBe(0);
	});

	test("a goal done again before its row was carried over is not paid again", async () => {
		await ensureMvmPacks(new Date(), everything);
		const userId = await enter(A);
		await oldRow(userId, A, "blade_bearers");
		expect(await report("ma/ep1/blade_bearers", [A])).toMatchObject({
			result: { first: [] },
			status: "applied",
		});
		expect(await xpOf(A)).toBe(0);
		expect(await statusOf(userId, "ma/ep1/blade_bearers")).toBe("completed");
		expect(await carryOverMvmChallenges()).toMatchObject({
			already: 1,
			moved: 0,
		});
	});
});
