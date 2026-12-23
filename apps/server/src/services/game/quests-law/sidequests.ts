// Team contract runs (#1251): how one is recorded while it runs and closed
// when it ends, shared by `teamcontracts.*` (./team-contract-runs.ts) and the
// events from when these were side quests (#865, #670): `sidequests.start`
// and `sidequests.complete`, which stay until every server has the plugin
// that sends the new ones. The plugin (titan-missions) runs the contract; a
// failed one only costs the reward. Every player a win paid also gets it in
// their contract history (./team-contracts.ts), so it shows and counts like
// their own contracts.
import { GameSideQuestRunModel, ProfileModel } from "@hype/db";
import {
	SIDEQUESTS,
	type SideQuestCompletePayload,
	type SideQuestStartPayload,
	TEAM_CONTRACT_GOAL,
	type TeamContractEntry,
} from "@hype/game-contract";

import type { EventCtx } from "../core/registry";
import type { ObjectId } from "../core/types";
import {
	recordTeamContractRuns,
	type TeamContractPaid,
} from "./team-contracts";

const MS = 1000;
const HOUR_MS = 3_600_000;
/** Clock slack between the plugin's start and the event (seconds). */
const START_SLACK_SECONDS = 60;

/** Record a run that just started (a repeated `runKey` changes nothing). */
export async function openRun(
	ctx: EventCtx,
	p: Omit<SideQuestStartPayload, "kind"> & { kind: TeamContractEntry },
	maxSeconds: number
): Promise<{ runId: string }> {
	const { session, server } = ctx;
	if (p.endsAt <= p.startedAt) {
		ctx.reject("INVALID_PAYLOAD", "Contract ends before it starts");
	}
	if (p.endsAt - p.startedAt > maxSeconds) {
		ctx.reject("INVALID_PAYLOAD", "Contract clock longer than allowed");
	}
	const run = await GameSideQuestRunModel.findOneAndUpdate(
		{ runKey: p.runKey, serverId: server._id },
		{
			$setOnInsert: {
				endsAt: new Date(p.endsAt * MS),
				goal: p.goal,
				kind: p.kind,
				startEventId: ctx.gameEventId,
				startedAt: new Date(p.startedAt * MS),
				team: p.team,
			},
		},
		{ returnDocument: "after", session, upsert: true }
	).lean<{ _id: ObjectId }>();
	return { runId: String(run?._id) };
}

/** `sidequests.start`. */
export function startSideQuest(ctx: EventCtx, p: SideQuestStartPayload) {
	return openRun(ctx, p, SIDEQUESTS.maxSeconds);
}

/** `DUPLICATE` when the run of `runKey` already ended. */
export async function rejectEnded(
	ctx: EventCtx,
	runKey: string
): Promise<void> {
	const existing = await GameSideQuestRunModel.findOne(
		{ runKey, serverId: ctx.server._id },
		{ completedAt: 1 },
		{ session: ctx.session }
	).lean<{ completedAt?: Date | null }>();
	if (existing?.completedAt) {
		ctx.reject("DUPLICATE", "This team contract already ended");
	}
}

/** A won run must have lasted `minSeconds` to `maxSeconds` (plus clock slack). */
export function checkWonBounds(ctx: EventCtx, startedAt: number): void {
	const occurred = Math.floor(ctx.occurredAt.getTime() / MS);
	if (startedAt > occurred + START_SLACK_SECONDS) {
		ctx.reject("INVALID_PAYLOAD", "Contract starts after its end");
	}
	const seconds = occurred - startedAt;
	if (
		seconds < SIDEQUESTS.minSeconds ||
		seconds > SIDEQUESTS.maxSeconds + START_SLACK_SECONDS
	) {
		ctx.reject("EXPIRED", "Contract run outside its time bounds");
	}
}

interface PaidRow {
	_id: string;
	n: number;
}

/**
 * Those of `steamIds` still under the hourly cap of paid wins. Goal contracts
 * do not count: they are spaced per server instead.
 */
export async function underHourlyCap(
	ctx: EventCtx,
	steamIds: string[]
): Promise<string[]> {
	const since = new Date(ctx.occurredAt.getTime() - HOUR_MS);
	const rows = await GameSideQuestRunModel.aggregate<PaidRow>([
		{
			$match: {
				completedAt: { $gte: since },
				kind: { $ne: TEAM_CONTRACT_GOAL },
				paid: { $in: steamIds },
			},
		},
		{ $unwind: "$paid" },
		{ $match: { paid: { $in: steamIds } } },
		{ $group: { _id: "$paid", n: { $sum: 1 } } },
	]).session(ctx.session);
	const counts = new Map(rows.map((r) => [r._id, r.n]));
	return steamIds.filter(
		(id) => (counts.get(id) ?? 0) < SIDEQUESTS.perPlayerPerHour
	);
}

/** The accounts of `steamIds`, in that order; players without one are left out. */
export async function profilesOf(
	ctx: EventCtx,
	steamIds: string[]
): Promise<{ steamId: string; userId: ObjectId }[]> {
	const profiles = await ProfileModel.find(
		{ steamId: { $in: steamIds } },
		{ steamId: 1, userId: 1 },
		{ session: ctx.session }
	).lean<{ steamId: string; userId?: ObjectId | null }[]>();
	const byId = new Map(profiles.map((pr) => [pr.steamId, pr.userId]));
	return steamIds.flatMap((steamId) => {
		const userId = byId.get(steamId);
		return userId ? [{ steamId, userId }] : [];
	});
}

/** Close the run of `runKey` (written now when its start never arrived). */
export async function closeRun(
	ctx: EventCtx,
	p: {
		contributors: string[];
		kind: TeamContractEntry;
		mode?: "scoring" | "single";
		objectives?: string[];
		outcome: SideQuestCompletePayload["outcome"];
		paid: string[];
		runKey: string;
		startedAt: number;
		team: SideQuestCompletePayload["team"];
		xp: number;
	}
): Promise<{ runId: ObjectId; startedAt: Date }> {
	const occurred = Math.floor(ctx.occurredAt.getTime() / MS);
	const startedAt = new Date(Math.min(p.startedAt, occurred) * MS);
	const run = await GameSideQuestRunModel.findOneAndUpdate(
		{ runKey: p.runKey, serverId: ctx.server._id },
		{
			$set: {
				completeEventId: ctx.gameEventId,
				completedAt: ctx.occurredAt,
				contributors: p.contributors,
				outcome: p.outcome,
				paid: p.paid,
				// A race starts as "both" and ends with its winner (#941).
				team: p.team,
				xp: p.xp,
				...(p.mode ? { mode: p.mode, objectives: p.objectives ?? [] } : {}),
			},
			$setOnInsert: {
				endsAt: ctx.occurredAt,
				goal: "",
				kind: p.kind,
				startedAt,
			},
		},
		{ returnDocument: "after", session: ctx.session, upsert: true }
	).lean<{ _id: ObjectId }>();
	if (!run) {
		throw new Error(`Team contract run ${p.runKey} was not written`);
	}
	return { runId: run._id, startedAt };
}

/**
 * Pay `xp` base XP to every contributor with a profile, under the hourly cap.
 * Returns who was paid and the XP the kernel actually granted.
 */
async function payContributors(
	ctx: EventCtx,
	contributors: string[],
	xp: number
): Promise<TeamContractPaid[]> {
	const paid: TeamContractPaid[] = [];
	const allowed = await underHourlyCap(ctx, contributors);
	for (const { steamId, userId } of await profilesOf(ctx, allowed)) {
		// biome-ignore lint/performance/noAwaitInLoops: grants run in order in one transaction
		const summary = await ctx.rewards.grant(
			userId,
			[{ baseMilliXp: xp * MS, kind: "xp", reason: "sideQuest" }],
			{ reason: "sidequests.complete" }
		);
		paid.push({ steamId, userId, xp: summary.xp });
		ctx.notice(steamId, "sidequests.rewarded", { steamId, xp: summary.xp });
	}
	return paid;
}

/** `sidequests.complete`: close the run, pay the contributors of a win. */
export async function completeSideQuest(
	ctx: EventCtx,
	p: SideQuestCompletePayload
) {
	await rejectEnded(ctx, p.runKey);
	const won = p.outcome === "won";
	if (won) {
		checkWonBounds(ctx, p.startedAt);
	}
	const xp = won ? Math.min(Math.max(0, p.xp), SIDEQUESTS.maxXp) : 0;
	const paid = xp > 0 ? await payContributors(ctx, p.contributors, xp) : [];
	const rewards = paid.map((r) => ({ steamId: r.steamId, xp: r.xp }));
	const { runId, startedAt } = await closeRun(ctx, {
		contributors: p.contributors,
		kind: p.kind,
		outcome: p.outcome,
		paid: rewards.map((r) => r.steamId),
		runKey: p.runKey,
		startedAt: p.startedAt,
		team: p.team,
		xp,
	});
	// The win in each paid player's contract history (nothing is paid twice:
	// the XP above was the reward). A failed run pays nobody and adds nothing,
	// like a personal contract that was never finished.
	await recordTeamContractRuns(ctx, { kind: p.kind, paid, runId, startedAt });
	return { rewards, runId: String(runId) };
}
