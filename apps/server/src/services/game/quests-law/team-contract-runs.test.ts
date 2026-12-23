// Team Contracts, one system (#1251): `teamcontracts.start` and
// `teamcontracts.complete` for every entry of the pool. A former side quest
// and a goal contract are paid by the same rule, land in the same history and
// keep the checks they had, also next to a server on the old plugin.
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_team_contracts?replicaSet=rs0 \
//      bun test src/services/game/quests-law/team-contract-runs.test.ts
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	ContractModel,
	ContractRunModel,
	GameMissionDefModel,
	GameSideQuestRunModel,
	InventoryItemModel,
	type mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import {
	type EventResult,
	SIDEQUESTS,
	TEAM_CONTRACT_REWARDS,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { teamContractKey } from "./team-contracts";

/** Six players: the head-count a goal contract needs. */
const PLAYERS = Array.from({ length: 6 }, (_, i) => `7656119800000200${i}`);
const [A = "", B = ""] = PLAYERS;
/** Seconds ago the players joined and the contract started. */
const JOINED = 590;
const STARTED = 580;
const KILLS = 50;

let app: App;

beforeAll(async () => {
	app = await setupGameTests(["Contract", "ContractRun", "GameSideQuestRun"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	await GameMissionDefModel.create({
		code: "kill",
		gamemode: "All",
		key: "kills",
		name: "Get kills",
		points: KILLS,
		score: 1,
	});
	await StoreItemModel.create({
		function: "",
		legacyId: 9001,
		name: "Crate Key",
		price: 0,
		quality: "Rare",
		type: "Consumable",
	});
});

interface Paid {
	rewards: { itemName: string; steamId: string; xp: number }[];
	runId: string;
}

const paidOf = (res: EventResult | undefined) => res?.result as Paid;

async function joined(sim: SimServer, steamIds: string[]) {
	const at = sim.now() - JOINED;
	for (const id of steamIds) {
		sim.connect(id, undefined, at);
	}
	await sim.heartbeat();
	await sim.flush();
}

async function send(
	sim: SimServer,
	type: string,
	payload: Record<string, unknown>
): Promise<EventResult | undefined> {
	const row = sim.emit(type, null, payload);
	const { results } = await sim.flush();
	return results.get(sim.eventId(row.seq));
}

const complete = (sim: SimServer, payload: Record<string, unknown>) =>
	send(sim, "teamcontracts.complete", {
		contributors: [A, B],
		entry: "escort",
		outcome: "won",
		startedAt: sim.now() - 120,
		team: "red",
		...payload,
	});

const winGoal = (sim: SimServer, payload: Record<string, unknown>) =>
	complete(sim, {
		entry: "goal",
		objectives: {
			goals: [KILLS],
			mode: "single",
			objectives: ["kills"],
			peakHumans: PLAYERS.length,
		},
		startedAt: sim.now() - STARTED,
		...payload,
	});

const winMission = (sim: SimServer, missionKey: string) =>
	send(sim, "missions.complete", {
		missionKey,
		mode: "single",
		objectives: ["kills"],
		startedAt: sim.now() - STARTED,
		team: "red",
		winners: [A, B],
	});

async function scoreOf(steamId: string): Promise<number> {
	const row = await ProfileModel.findOne({ steamId }).lean<{
		score?: number;
	}>();
	return row?.score ?? 0;
}

interface HistoryRow {
	category?: string;
	contractId: mongoose.Types.ObjectId;
	status: string;
	steamId: string;
	team?: { kind: string; runId: mongoose.Types.ObjectId; xp: number };
}

const history = () => ContractRunModel.find({}).lean<HistoryRow[]>();

describe("team contracts, one system (#1251)", () => {
	test("a former side quest is recorded, paid by its difficulty and kept in the history", async () => {
		const sim = await createSimServer(app);
		await joined(sim, PLAYERS);
		const before = await scoreOf(A);
		const startedAt = sim.now() - 120;
		const started = await send(sim, "teamcontracts.start", {
			endsAt: startedAt + 240,
			entry: "escort",
			goal: "Walk the Civilian to the marker",
			runKey: "tc-1",
			startedAt,
			team: "red",
		});
		expect(started?.status).toBe("applied");

		const res = await complete(sim, { runKey: "tc-1", startedAt });
		expect(res?.status).toBe("applied");
		const { rewards, runId } = paidOf(res);
		expect(rewards.map((r) => r.steamId)).toEqual([A, B]);
		expect(runId).toBe(
			(started?.result as { runId: string } | undefined)?.runId ?? ""
		);
		expect(rewards[0]?.xp).toBeGreaterThanOrEqual(
			TEAM_CONTRACT_REWARDS.normalXp
		);
		expect((await scoreOf(A)) - before).toBe(rewards[0]?.xp ?? -1);

		const run = await GameSideQuestRunModel.findById(runId).lean<{
			goal: string;
			kind: string;
			outcome: string;
			paid: string[];
			xp: number;
		}>();
		expect(run).toMatchObject({
			goal: "Walk the Civilian to the marker",
			kind: "escort",
			outcome: "won",
			paid: [A, B],
			xp: TEAM_CONTRACT_REWARDS.normalXp,
		});
		const rows = await history();
		expect(rows.map((r) => r.steamId).sort()).toEqual([A, B].sort());
		for (const row of rows) {
			expect(row.status).toBe("rewarded");
			expect(row.category).toBe("team");
			expect(row.team?.kind).toBe("escort");
			expect(String(row.team?.runId)).toBe(runId);
		}
	});

	test("a goal contract pays the epic reward with a certain item, into the same history", async () => {
		const sim = await createSimServer(app);
		await joined(sim, PLAYERS);
		const res = await winGoal(sim, { runKey: "tc-goal" });
		expect(res?.status).toBe("applied");
		const { rewards, runId } = paidOf(res);
		expect(rewards).toHaveLength(2);
		for (const reward of rewards) {
			expect(reward.xp).toBeGreaterThanOrEqual(TEAM_CONTRACT_REWARDS.epicXp);
			expect(reward.itemName).toBe("Crate Key");
		}
		expect(await InventoryItemModel.countDocuments({})).toBe(2);
		const run = await GameSideQuestRunModel.findById(runId).lean<{
			kind: string;
			mode?: string;
			objectives?: string[];
		}>();
		expect(run).toMatchObject({
			kind: "goal",
			mode: "single",
			objectives: ["kills"],
		});
		const contract = await ContractModel.findOne({
			legacyId: teamContractKey("goal"),
		}).lean<{ _id: mongoose.Types.ObjectId; name: string }>();
		expect(contract?.name).toBe("Team objectives");
		const rows = await history();
		expect(rows).toHaveLength(2);
		expect(String(rows[0]?.contractId)).toBe(String(contract?._id));
	});

	test("goal contracts are 30 minutes apart across the old and the new event", async () => {
		const oldFirst = await createSimServer(app);
		await joined(oldFirst, PLAYERS);
		expect((await winMission(oldFirst, "m-1"))?.status).toBe("applied");
		// The old event writes the same history as the new one.
		const rows = await history();
		expect(rows.map((r) => r.team?.kind)).toEqual(["goal", "goal"]);
		expect((await winGoal(oldFirst, { runKey: "tc-soon" }))?.code).toBe(
			"TOO_SOON"
		);

		const newFirst = await createSimServer(app);
		await joined(newFirst, PLAYERS);
		expect((await winGoal(newFirst, { runKey: "tc-first" }))?.status).toBe(
			"applied"
		);
		expect((await winMission(newFirst, "m-2"))?.code).toBe("TOO_SOON");
		// A former side quest has no such wait.
		expect((await complete(newFirst, { runKey: "tc-next" }))?.status).toBe(
			"applied"
		);
	});

	test("a goal contract keeps the checks of missions.complete", async () => {
		const small = await createSimServer(app);
		await joined(small, [A, B]);
		expect((await winGoal(small, { runKey: "tc-few" }))?.code).toBe(
			"NOT_ENOUGH_PLAYERS"
		);

		const sim = await createSimServer(app);
		await joined(sim, PLAYERS);
		const objectives = {
			goals: [KILLS],
			mode: "single",
			objectives: ["nope"],
			peakHumans: PLAYERS.length,
		};
		expect(
			(await winGoal(sim, { objectives, runKey: "tc-unknown" }))?.code
		).toBe("UNKNOWN_OBJECTIVE");
		expect(
			(
				await winGoal(sim, {
					objectives: { ...objectives, goals: [1], objectives: ["kills"] },
					runKey: "tc-low",
				})
			)?.code
		).toBe("GOAL_TOO_LOW");
		expect(await ContractRunModel.countDocuments({})).toBe(0);
	});

	test("a contract ends once; a failed one pays and records nothing", async () => {
		const sim = await createSimServer(app);
		await joined(sim, PLAYERS);
		expect((await complete(sim, { runKey: "tc-once" }))?.status).toBe(
			"applied"
		);
		const score = await scoreOf(A);
		expect((await complete(sim, { runKey: "tc-once" }))?.code).toBe(
			"DUPLICATE"
		);
		const failed = await complete(sim, {
			entry: "goal",
			outcome: "failed",
			runKey: "tc-failed",
			team: "both",
		});
		expect(failed?.status).toBe("applied");
		expect(paidOf(failed).rewards).toHaveLength(0);
		expect(await scoreOf(A)).toBe(score);
		expect(await ContractRunModel.countDocuments({})).toBe(2);
	});

	test("the hourly cap counts old and new wins together, goal contracts apart", async () => {
		const sim = await createSimServer(app);
		await joined(sim, PLAYERS);
		await send(sim, "sidequests.complete", {
			contributors: [A],
			kind: "giant",
			outcome: "won",
			runKey: "sq-old",
			startedAt: sim.now() - 60,
			team: "red",
			xp: 100,
		});
		for (let i = 1; i < SIDEQUESTS.perPlayerPerHour; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one win after the other
			const res = await complete(sim, {
				contributors: [A],
				runKey: `tc-cap-${i}`,
			});
			expect(paidOf(res).rewards).toHaveLength(1);
		}
		const over = await complete(sim, { runKey: "tc-over" });
		expect(over?.status).toBe("applied");
		expect(paidOf(over).rewards.map((r) => r.steamId)).toEqual([B]);
		const goal = await winGoal(sim, { runKey: "tc-cap-goal" });
		expect(paidOf(goal).rewards.map((r) => r.steamId)).toEqual([A, B]);
	});
});
