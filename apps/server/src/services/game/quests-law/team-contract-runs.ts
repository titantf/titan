// Team Contracts, one system (#1251): the server-scoped `teamcontracts.start`
// (records the running contract) and `teamcontracts.complete` (closes it and,
// when won, pays every contributor). One pool: the entry is `goal` (law
// objectives) or a former side quest. One reward rule for all of them, XP and
// an item chance by difficulty (`TEAM_CONTRACT_REWARDS`), decided here and
// never sent by the plugin. One history: a paid player gets the win in their
// contract history (./team-contracts.ts).
//
// The events from before (`missions.complete`, `sidequests.*`) keep working
// until every server has the new plugin.
import { randomInt } from "@hype/db/lib/fair";
import {
	MISSIONS,
	SIDEQUESTS,
	TEAM_CONTRACT_GOAL,
	type TeamContractCompletePayload,
	type TeamContractEntry,
	type TeamContractStartPayload,
	teamContractReward,
} from "@hype/game-contract";

import type { EventCtx } from "../core/registry";
import type { Reward } from "../core/rewards";
import type { ObjectId } from "../core/types";
import {
	checkGoalObjectives,
	checkGoalSpacing,
	checkGoalStart,
} from "./goal-checks";
import { randomRewardItem } from "./missions";
import {
	checkWonBounds,
	closeRun,
	openRun,
	profilesOf,
	rejectEnded,
	underHourlyCap,
} from "./sidequests";
import {
	recordTeamContractRuns,
	type TeamContractPaid,
} from "./team-contracts";

const MS = 1000;
const PERCENT = 100;

/** `teamcontracts.start`: record the run (a repeated `runKey` changes nothing). */
export async function startTeamContract(
	ctx: EventCtx,
	p: TeamContractStartPayload
) {
	const { entry, ...run } = p;
	return await openRun(
		ctx,
		{ ...run, kind: entry },
		entry === TEAM_CONTRACT_GOAL ? MISSIONS.maxSeconds : SIDEQUESTS.maxSeconds
	);
}

interface RewardRow {
	itemId: string | null;
	itemName: string;
	itemQuality: string;
	steamId: string;
	xp: number;
}

/** Pay one contributor the reward of `entry` and tell them. */
async function payOne(
	ctx: EventCtx,
	entry: TeamContractEntry,
	who: { steamId: string; userId: ObjectId }
): Promise<RewardRow> {
	const { itemPercent, xp } = teamContractReward(entry);
	const item =
		randomInt(0, PERCENT) < itemPercent
			? await randomRewardItem(ctx.session)
			: null;
	const grant: Reward[] = [
		{ baseMilliXp: xp * MS, kind: "xp", reason: "teamContract" },
	];
	if (item) {
		grant.push({ itemRef: String(item._id), kind: "item", qty: 1 });
	}
	const summary = await ctx.rewards.grant(who.userId, grant, {
		reason: "teamcontracts.complete",
	});
	const reward: RewardRow = {
		itemId: item ? String(item._id) : null,
		itemName: item?.name ?? "",
		itemQuality: item?.quality ?? "",
		steamId: who.steamId,
		xp: summary.xp,
	};
	ctx.notice(who.steamId, "teamcontracts.rewarded", { ...reward, entry });
	return reward;
}

/** Refuse a win that cannot be real, by the rules of its kind. */
async function checkWin(ctx: EventCtx, p: TeamContractCompletePayload) {
	if (!p.objectives) {
		checkWonBounds(ctx, p.startedAt);
		return;
	}
	await checkGoalStart(ctx, p.startedAt);
	await checkGoalSpacing(ctx);
	await checkGoalObjectives(ctx, { ...p.objectives, startedAt: p.startedAt });
}

/**
 * Pay every contributor with a profile. A former side quest pays a player only
 * so often an hour; a goal contract has its own 30 minutes between two.
 */
async function payWin(
	ctx: EventCtx,
	p: TeamContractCompletePayload
): Promise<{ paid: TeamContractPaid[]; rewards: RewardRow[] }> {
	const allowed =
		p.entry === TEAM_CONTRACT_GOAL
			? p.contributors
			: await underHourlyCap(ctx, p.contributors);
	const paid: TeamContractPaid[] = [];
	const rewards: RewardRow[] = [];
	for (const who of await profilesOf(ctx, allowed)) {
		// biome-ignore lint/performance/noAwaitInLoops: grants run in order in one transaction
		const reward = await payOne(ctx, p.entry, who);
		rewards.push(reward);
		paid.push({ ...who, xp: reward.xp });
	}
	return { paid, rewards };
}

/** `teamcontracts.complete`: close the run, pay the contributors of a win. */
export async function completeTeamContract(
	ctx: EventCtx,
	p: TeamContractCompletePayload
) {
	await rejectEnded(ctx, p.runKey);
	const won = p.outcome === "won";
	if (won) {
		await checkWin(ctx, p);
	}
	const { paid, rewards } = won
		? await payWin(ctx, p)
		: { paid: [], rewards: [] };
	const { runId, startedAt } = await closeRun(ctx, {
		contributors: p.contributors,
		kind: p.entry,
		mode: p.objectives?.mode,
		objectives: p.objectives?.objectives,
		outcome: p.outcome,
		paid: paid.map((r) => r.steamId),
		runKey: p.runKey,
		startedAt: p.startedAt,
		team: p.team,
		xp: won ? teamContractReward(p.entry).xp : 0,
	});
	await recordTeamContractRuns(ctx, { kind: p.entry, paid, runId, startedAt });
	return { rewards, runId: String(runId) };
}
