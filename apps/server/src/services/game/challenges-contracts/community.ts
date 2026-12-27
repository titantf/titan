// Weekly community challenge (legacy titan/challenge/community.sp):
// - server section `community` (current week, its law module and filter);
// - player section `community` (contribution to the current week);
// - `community:<weekId>` counters: the player's contribution is `$inc`ed in
//   the event transaction; the week's progress is NOT (one document shared by
//   every server): a `GameCommunityDelta` row is inserted instead and folded
//   into the week after commit (./community-fold.ts), which also runs the
//   challenges package's `completeCommunityChallenge` when the goal is reached
//   (it rewards every contributor once; the `pkg-challenges` job is the backstop).

import { overtimeStageText } from "@hype/contracts/community-overtime";
import { toldTask } from "@hype/contracts/law-bots";
import {
	CommunityChallengeContributionModel,
	CommunityChallengeModel,
	CommunityChallengeWeekModel,
	GameCommunityDeltaModel,
	GameCommunityLawModel,
	type mongoose,
} from "@hype/db";
import type { CommunityServerSection } from "@hype/game-contract";

import { weekName } from "../../challenges/community-goal";
import {
	overtimeView,
	ownOvertimePoints,
} from "../../challenges/community-overtime-view";
import { refuseIdleLaw } from "../core/idle-server";
import type {
	CounterEntryInput,
	CounterWindow,
	EventCtx,
	SectionLoadCtx,
} from "../core/registry";
import { clampDelta, isObjectId, unix } from "./caps";
import { foldSoon, pendingCommunityPoints } from "./community-fold";
import { filterOf } from "./law";
import { refuseOutsideRound } from "./round-side";

type Id = mongoose.Types.ObjectId;

/** Current week: latest one not expired yet (legacy ORDER BY id DESC LIMIT 1). */
async function currentWeek(now: Date) {
	return await CommunityChallengeWeekModel.findOne(
		{ expiresAt: { $gte: now } },
		{
			challengeId: 1,
			expiresAt: 1,
			goal: 1,
			overtime: 1,
			progress: 1,
			rewardMultiplier: 1,
			week: 1,
		}
	)
		.sort({ week: -1 })
		.lean();
}

async function lawOf(challengeId: Id, session?: mongoose.ClientSession) {
	return await GameCommunityLawModel.findOne(
		{ challengeId },
		{ filter: 1, module: 1 },
		session ? { session } : {}
	).lean();
}

export async function loadCommunityServerSection(): Promise<CommunityServerSection> {
	const week = await currentWeek(new Date());
	if (!week) {
		return { week: null };
	}
	const [challenge, law, pending] = await Promise.all([
		CommunityChallengeModel.findById(week.challengeId, {
			name: 1,
			points: 1,
		}).lean(),
		lawOf(week.challengeId),
		pendingCommunityPoints(week._id),
	]);
	const module = law?.module ?? "";
	const filter = filterOf({ filter: law?.filter });
	// The goal counts as it is stored; its name says who counts (#1607).
	const name = toldTask({
		filter,
		module,
		text: weekName(challenge, week.goal),
	});
	const overtime = overtimeView(week);
	return {
		week: {
			expiresAt: unix(week.expiresAt),
			filter,
			goal: week.goal,
			id: String(week._id),
			module,
			name,
			number: week.week,
			...(week.overtime && overtime
				? {
						overtime: {
							from: Math.floor(week.overtime.from),
							stages: overtime.stages.map((stage) => ({
								points: stage.points,
								reward: overtimeStageText(stage),
							})),
						},
					}
				: {}),
			progress: Math.floor(week.progress + pending),
		},
	};
}

export async function loadCommunitySection(ctx: SectionLoadCtx) {
	const week = await currentWeek(new Date());
	if (!week) {
		return { contribution: 0, weekId: null };
	}
	const row = await CommunityChallengeContributionModel.findOne(
		{ steamId: ctx.steamId, weekId: week._id },
		{ overtimeBase: 1, points: 1 }
	).lean();
	return {
		contribution: Math.floor(row?.points ?? 0),
		...(week.overtime
			? { overtimePoints: row ? ownOvertimePoints(row) : 0 }
			: {}),
		weekId: String(week._id),
	};
}

/**
 * The player's new part in the game. After the end of the week the game may
 * show the next one already, so it asks for the part of that one instead.
 */
function showPart(
	ctx: EventCtx,
	week: { expiresAt: Date; overtime?: unknown },
	part: Parameters<typeof ownOvertimePoints>[0]
): void {
	const steamId = ctx.steamId as string;
	if (week.expiresAt.getTime() <= ctx.occurredAt.getTime()) {
		ctx.touch(steamId, "community");
		return;
	}
	ctx.hot(steamId, "community.contribution", Math.floor(part.points));
	if (week.overtime) {
		ctx.hot(steamId, "community.overtimePoints", ownOvertimePoints(part));
	}
}

/** `community:<weekId>` handler. */
export async function applyCommunityCounters(
	ctx: EventCtx,
	entries: CounterEntryInput[],
	window: CounterWindow
): Promise<{ ignored: string[] }> {
	const steamId = ctx.steamId as string;
	const ignored: string[] = [];
	for (const entry of entries) {
		const [weekId] = entry.parts;
		const week =
			entry.parts.length === 1 && isObjectId(weekId)
				? // biome-ignore lint/performance/noAwaitInLoops: one entry per week in practice
					await CommunityChallengeWeekModel.findById(
						weekId,
						{
							challengeId: 1,
							expiresAt: 1,
							goal: 1,
							overtime: 1,
							progress: 1,
							status: 1,
						},
						{ session: ctx.session }
					).lean()
				: null;
		// Points made before the week ended count when they are sent after it.
		if (!week || week.expiresAt.getTime() <= window.from.getTime()) {
			ignored.push(entry.key);
			continue;
		}
		const law = await lawOf(week.challengeId, ctx.session);
		const code = law?.module ?? "";
		const paid = refuseIdleLaw(ctx, "community", [entry], () => code);
		const round = await refuseOutsideRound(
			ctx,
			"community",
			paid.allowed,
			window,
			() => ({ code, filter: law?.filter })
		);
		if (round.allowed.length === 0) {
			ignored.push(entry.key);
			continue;
		}
		const delta = clampDelta(
			ctx,
			entry.key,
			entry.delta,
			law?.module ?? "",
			window
		);
		if (delta <= 0) {
			continue;
		}
		// The shared week document is folded after commit (./community-fold.ts).
		await GameCommunityDeltaModel.create([{ delta, weekId: week._id }], {
			session: ctx.session,
		});
		const contribution =
			await CommunityChallengeContributionModel.findOneAndUpdate(
				{ steamId, weekId: week._id },
				{ $inc: { points: delta }, $set: { userId: ctx.userId } },
				{
					projection: { overtimeBase: 1, points: 1 },
					returnDocument: "after",
					session: ctx.session,
					upsert: true,
				}
			).lean();
		if (contribution) {
			showPart(ctx, week, contribution);
		}
		const weekKey = String(week._id);
		ctx.afterCommit(async () => {
			await foldSoon(weekKey);
		});
	}
	return { ignored };
}
