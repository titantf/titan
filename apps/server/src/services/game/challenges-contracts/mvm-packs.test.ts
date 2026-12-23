// Machine Attacks and 30 Waves as normal challenge packs (#1482): the sets are
// made from the mission catalogue and hidden with their mission, a goal a game
// server reports counts as one step and pays once, and what was finished in
// the old checklist carries over without being paid again.
import { beforeEach, describe, expect, test } from "bun:test";

import {
	ChallengeModel,
	ChallengeRewardModel,
	ChallengeSetModel,
	ChallengeSetRewardModel,
	GameMvmChallengeModel,
	ProfileModel,
	StoreItemModel,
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
import {
	EPISODE_BONUS,
	ensureMvmPacks,
	MVM_SETS,
	MVM_STEP_XP,
} from "../../challenges/mvm-packs";
import {
	A,
	B,
	type Id,
	join,
	sectionOf,
	seedStore,
	setupSuite,
	suite,
} from "./challenges-contracts.fixtures";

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
