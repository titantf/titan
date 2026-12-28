// Team mission goal scaling (`MISSION_SCALE`): `missions.complete` carries the
// final goals and the peak humans they are based on; the server recomputes the
// minimum from the pool entries and the larger of the reported peak and its
// own session peak during the run (minus the slack), rejects `GOAL_TOO_LOW`
// below it, and accepts payloads of plugins from before goal scaling.
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_quests-law?replicaSet=rs0 \
//      bun test src/services/game/quests-law/missions-scale.test.ts
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	GameEventModel,
	GameMissionDefModel,
	GameMissionRunModel,
	mongoose,
} from "@hype/db";
import {
	type EventResult,
	LIMITS,
	MISSION_SCALE,
	missionObjectiveGoal,
	missionPlayingTo,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { peakSessionsBetween } from "../core/presence-peak";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";

/** 16 distinct players. */
const PLAYERS = Array.from(
	{ length: 16 },
	(_, i) => `765611980000010${String(i).padStart(2, "0")}`
);
const [A = "", B = ""] = PLAYERS;
const KILLS_POINTS = 50;
/**
 * Seconds ago the run's players joined: a new install's first events may
 * predate its first batch by at most `firstSeenSlackSeconds` (CLOCK_REGRESSION
 * "Predates the install" beyond that), so stay just inside it.
 */
const JOINED = LIMITS.firstSeenSlackSeconds - 10;
const CAPS_POINTS = 3;

let app: App;

beforeAll(async () => {
	app = await setupGameTests(["Contract", "ContractRun"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	await GameMissionDefModel.create([
		{
			code: "kill",
			gamemode: "All",
			key: "kills",
			name: "Get kills",
			points: KILLS_POINTS,
			score: 1,
		},
		{
			code: "capture",
			gamemode: "All",
			key: "caps",
			name: "Capture",
			points: CAPS_POINTS,
			score: 5,
		},
	]);
});

/** Players connected `seconds` ago, corroborated by a heartbeat. */
async function joinedSince(
	sim: SimServer,
	seconds: number,
	steamIds: string[]
) {
	const at = sim.now() - seconds;
	for (const id of steamIds) {
		sim.connect(id, undefined, at);
	}
	await sim.heartbeat();
	await sim.flush();
}

async function complete(
	sim: SimServer,
	payload: Record<string, unknown>
): Promise<EventResult | undefined> {
	const row = sim.emit("missions.complete", null, {
		missionKey: `m-${sim.now()}-${Math.floor(Math.random() * 9000) + 1000}`,
		mode: "single",
		objectives: ["kills"],
		startedAt: sim.now() - 580,
		team: "red",
		winners: [A, B],
		...payload,
	});
	const { results } = await sim.flush();
	return results.get(sim.eventId(row.seq));
}

describe("missions.complete goal check", () => {
	test("accepts the formula's goal for the reported peak, rejects a lower one", async () => {
		const sim = await createSimServer(app);
		await joinedSince(sim, JOINED, PLAYERS.slice(0, 12));
		const goal = missionObjectiveGoal(KILLS_POINTS, 12);
		expect(goal).toBe(KILLS_POINTS);

		// The pool's fixed points for a peak of 18 are too low: 50 < 75.
		const low = await complete(sim, {
			goals: [KILLS_POINTS],
			peakHumans: 18,
		});
		expect(low?.code).toBe("GOAL_TOO_LOW");
		expect(await GameMissionRunModel.countDocuments()).toBe(0);

		const ok = await complete(sim, { goals: [goal], peakHumans: 12 });
		expect(ok?.status).toBe("applied");
		expect(await GameMissionRunModel.countDocuments()).toBe(1);
	});

	test("a goal above the minimum is accepted (the plugin only raises it)", async () => {
		const sim = await createSimServer(app);
		await joinedSince(sim, JOINED, PLAYERS.slice(0, 6));
		const ok = await complete(sim, {
			goals: [missionObjectiveGoal(KILLS_POINTS, 6) + 10],
			peakHumans: 6,
		});
		expect(ok?.status).toBe("applied");
	});

	test("uses the server's own session peak when the plugin reports fewer players", async () => {
		const sim = await createSimServer(app);
		await joinedSince(sim, JOINED, PLAYERS.slice(0, 14));
		// 14 sessions minus the slack of 2: the goal must be the one for 12.
		const serverHumans = 14 - MISSION_SCALE.sessionSlack;
		const reported = await complete(sim, {
			goals: [missionObjectiveGoal(KILLS_POINTS, 6)],
			peakHumans: 6,
		});
		expect(reported?.code).toBe("GOAL_TOO_LOW");
		const ok = await complete(sim, {
			goals: [missionObjectiveGoal(KILLS_POINTS, serverHumans)],
			peakHumans: 6,
		});
		expect(ok?.status).toBe("applied");
		const event = await GameEventModel.findOne({ eventId: ok?.id }).lean<{
			extra?: { missionGoals?: Record<string, unknown> };
		}>();
		expect(event?.extra?.missionGoals).toMatchObject({
			humans: serverHumans,
			peakHumans: 6,
			required: [missionObjectiveGoal(KILLS_POINTS, serverHumans)],
			sessions: 14,
		});
	});

	test("players who left during the run still count (goals never go down)", async () => {
		const sim = await createSimServer(app);
		await joinedSince(sim, JOINED, PLAYERS.slice(0, 14));
		// Eight leave halfway through the run.
		sim.clockOffset = -300;
		for (const id of PLAYERS.slice(6, 14)) {
			sim.disconnect(id);
		}
		await sim.flush();
		sim.clockOffset = 0;
		const left = await complete(sim, {
			goals: [missionObjectiveGoal(KILLS_POINTS, 6)],
			peakHumans: 6,
		});
		expect(left?.code).toBe("GOAL_TOO_LOW");
		const ok = await complete(sim, {
			goals: [missionObjectiveGoal(KILLS_POINTS, 12)],
			peakHumans: 6,
		});
		expect(ok?.status).toBe("applied");
	});

	test("players still loading in do not raise the minimum", async () => {
		const sim = await createSimServer(app);
		await joinedSince(sim, JOINED, PLAYERS.slice(0, 6));
		// Eight connect 100 s before completion: their sessions are younger
		// than joinSeconds (loading, picking a team), the plugin did not count them.
		await joinedSince(
			sim,
			MISSION_SCALE.joinSeconds - 20,
			PLAYERS.slice(6, 14)
		);
		const ok = await complete(sim, {
			goals: [missionObjectiveGoal(KILLS_POINTS, 6)],
			peakHumans: 6,
		});
		expect(ok?.status).toBe("applied");
	});

	test("scoring mode checks the playing-to score", async () => {
		const sim = await createSimServer(app);
		await joinedSince(sim, JOINED, PLAYERS.slice(0, 8));
		const scoring = { mode: "scoring", objectives: ["kills", "caps"] };
		const low = await complete(sim, {
			...scoring,
			goals: [missionPlayingTo(6)],
			peakHumans: 18,
		});
		expect(low?.code).toBe("GOAL_TOO_LOW");
		const ok = await complete(sim, {
			...scoring,
			goals: [missionPlayingTo(18)],
			peakHumans: 18,
		});
		expect(ok?.status).toBe("applied");
	});

	test("a Slender goal follows the players in the round, not everyone waiting", async () => {
		await GameMissionDefModel.create({
			code: "sf_finditem",
			gamemode: "Slender",
			key: "slender-pages",
			name: "Collect pages",
			points: 20,
			score: 3,
		});
		const sim = await createSimServer(app);
		await joinedSince(sim, JOINED, PLAYERS);
		const objectives = ["slender-pages"];
		const low = await complete(sim, {
			goals: [missionObjectiveGoal(20, 6) - 1],
			objectives,
			peakHumans: 6,
		});
		expect(low?.code).toBe("GOAL_TOO_LOW");
		// Staff tag them with the full name of the mode too (#3772).
		await GameMissionDefModel.updateOne(
			{ key: "slender-pages" },
			{ $set: { gamemode: "Slender Fortress" } }
		);
		const ok = await complete(sim, {
			goals: [missionObjectiveGoal(20, 6)],
			objectives,
			peakHumans: 6,
		});
		expect(ok?.status).toBe("applied");
	});

	test("single mode checks every objective's own goal", async () => {
		const sim = await createSimServer(app);
		await joinedSince(sim, JOINED, PLAYERS.slice(0, 6));
		const objectives = ["kills", "caps"];
		const good = [
			missionObjectiveGoal(KILLS_POINTS, 18),
			missionObjectiveGoal(CAPS_POINTS, 18),
		];
		const low = await complete(sim, {
			goals: [good[0], CAPS_POINTS],
			objectives,
			peakHumans: 18,
		});
		expect(low?.code).toBe("GOAL_TOO_LOW");
		const ok = await complete(sim, { goals: good, objectives, peakHumans: 18 });
		expect(ok?.status).toBe("applied");
	});

	test("an old plugin's payload (no goals, no peak) is accepted during the rollout", async () => {
		const sim = await createSimServer(app);
		await joinedSince(sim, JOINED, PLAYERS.slice(0, 14));
		const ok = await complete(sim, {});
		expect(ok?.status).toBe("applied");
		const event = await GameEventModel.findOne({ eventId: ok?.id }).lean<{
			extra?: { missionGoals?: unknown };
		}>();
		expect(event?.extra?.missionGoals).toBe("legacy");
	});

	test("goals and peakHumans go together and match the objectives", async () => {
		const sim = await createSimServer(app);
		await joinedSince(sim, JOINED, PLAYERS.slice(0, 6));
		const goalOnly = await complete(sim, { goals: [KILLS_POINTS] });
		expect(goalOnly?.code).toBe("INVALID_PAYLOAD");
		const peakOnly = await complete(sim, { peakHumans: 6 });
		expect(peakOnly?.code).toBe("INVALID_PAYLOAD");
		const tooMany = await complete(sim, {
			goals: [KILLS_POINTS, KILLS_POINTS],
			peakHumans: 6,
		});
		expect(tooMany?.code).toBe("INVALID_PAYLOAD");
		const scoringTwo = await complete(sim, {
			goals: [120, 120],
			mode: "scoring",
			objectives: ["kills", "caps"],
			peakHumans: 12,
		});
		expect(scoringTwo?.code).toBe("INVALID_PAYLOAD");
	});
});

describe("peakSessionsBetween", () => {
	test("counts distinct players at once, conservatively", async () => {
		const sim = await createSimServer(app);
		await joinedSince(sim, JOINED, PLAYERS.slice(0, 4));
		// Two leave 400 s ago.
		sim.clockOffset = -400;
		for (const id of PLAYERS.slice(0, 2)) {
			sim.disconnect(id);
		}
		await sim.flush();
		sim.clockOffset = 0;
		// 300 s ago one new player joins and two who stayed reconnect: a
		// reconnect never counts twice.
		await joinedSince(sim, 300, PLAYERS.slice(2, 5));
		const now = sim.now();
		const serverId = new mongoose.Types.ObjectId(sim.serverId);
		const at = (s: number) => new Date(s * 1000);
		expect(await peakSessionsBetween(serverId, at(now - 590), at(now))).toBe(4);
		// After the two left: 2 stayed + 1 new player.
		expect(
			await peakSessionsBetween(serverId, at(now - 200), at(now - 100))
		).toBe(3);
		// Before anyone joined.
		expect(
			await peakSessionsBetween(serverId, at(now - 900), at(now - 700))
		).toBe(0);
	});
});
