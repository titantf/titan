// Checks of a won team contract with law objectives (#1251), shared by the old
// `missions.complete` and the `goal` entry of `teamcontracts.complete`, so both
// events accept and refuse exactly the same runs: its clock, the head-count
// when it started, 30 minutes between two of them, the objectives and their
// goals (mission-goals.ts).
import {
	GameMissionDefModel,
	GameMissionRunModel,
	GameSideQuestRunModel,
} from "@hype/db";
import {
	MISSIONS,
	TEAM_CONTRACT_GOAL,
	type TeamContractObjectives,
} from "@hype/game-contract";

import { countSessionsAt } from "../core/presence";
import type { EventCtx } from "../core/registry";
import { checkMissionGoals } from "./mission-goals";

const MS = 1000;
/** Clock slack between the plugin's start and the event (seconds). */
const START_SLACK_SECONDS = 60;

/** Its clock and the players it started with. */
export async function checkGoalStart(
	ctx: EventCtx,
	startedAt: number
): Promise<void> {
	const { server, session } = ctx;
	const occurred = Math.floor(ctx.occurredAt.getTime() / MS);
	if (startedAt > occurred + START_SLACK_SECONDS) {
		ctx.reject("INVALID_PAYLOAD", "Contract starts after its completion");
	}
	if (occurred - startedAt > MISSIONS.maxSeconds + START_SLACK_SECONDS) {
		ctx.reject("EXPIRED", "Contract ran longer than its time limit");
	}
	if (server.trust === "dev") {
		return;
	}
	// Legacy checked the head-count when the mission STARTED (players may
	// leave before it completes); judged as of then, so a replay after an
	// outage counts the sessions of that time, not the ones open now.
	const open = await countSessionsAt(
		server._id,
		new Date(Math.min(startedAt, occurred) * MS),
		session
	);
	if (open < MISSIONS.minPlayers) {
		ctx.reject("NOT_ENOUGH_PLAYERS", "Too few players for a goal contract");
	}
}

/** When this server last won a goal contract, through either event. */
async function lastGoalWon(ctx: EventCtx): Promise<Date | null> {
	const { server, session } = ctx;
	const mission = await GameMissionRunModel.findOne(
		{ serverId: server._id },
		{ completedAt: 1 },
		{ session }
	)
		.sort({ completedAt: -1 })
		.lean<{ completedAt: Date }>();
	const contract = await GameSideQuestRunModel.findOne(
		{
			completedAt: { $ne: null },
			kind: TEAM_CONTRACT_GOAL,
			outcome: "won",
			serverId: server._id,
		},
		{ completedAt: 1 },
		{ session }
	)
		.sort({ completedAt: -1 })
		.lean<{ completedAt: Date }>();
	if (!(mission && contract)) {
		return (mission ?? contract)?.completedAt ?? null;
	}
	return mission.completedAt > contract.completedAt
		? mission.completedAt
		: contract.completedAt;
}

/** `TOO_SOON` within `minIntervalSeconds` of the last won one. */
export async function checkGoalSpacing(ctx: EventCtx): Promise<void> {
	const last = await lastGoalWon(ctx);
	if (
		last &&
		Math.abs(ctx.occurredAt.getTime() - last.getTime()) <
			MISSIONS.minIntervalSeconds * MS
	) {
		ctx.reject("TOO_SOON", "Another goal contract was won under 30 min ago");
	}
}

/** What a run says about its objectives (old plugins send no goals). */
export type GoalRun = Pick<TeamContractObjectives, "mode" | "objectives"> &
	Partial<Pick<TeamContractObjectives, "goals" | "peakHumans">> & {
		startedAt: number;
	};

/** Its objectives are in the pool, fit the mode and had high enough goals. */
export async function checkGoalObjectives(
	ctx: EventCtx,
	run: GoalRun
): Promise<void> {
	const defs = await GameMissionDefModel.find(
		{ enabled: true, key: { $in: run.objectives } },
		{ key: 1, points: 1, score: 1 },
		{ session: ctx.session }
	).lean<{ key: string; points?: number; score?: number }[]>();
	if (defs.length !== run.objectives.length) {
		ctx.reject("UNKNOWN_OBJECTIVE", "Objective not in the mission pool");
	}
	if (run.mode === "scoring" && defs.some((d) => (d.score ?? 0) <= 0)) {
		ctx.reject("UNKNOWN_OBJECTIVE", "Objective cannot be used for scoring");
	}
	await checkMissionGoals(ctx, run, defs);
}
