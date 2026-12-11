// Weekly community challenge (legacy titan/challenge/community.sp):
// - server section `community` (current week, its law module and filter);
// - player section `community` (contribution to the current week);
// - `community:<weekId>` counters: the player's contribution is `$inc`ed in
//   the event transaction; the week's progress is NOT (one document shared by
//   every server): a `GameCommunityDelta` row is inserted instead and folded
//   into the week after commit (./community-fold.ts), which also runs the
//   challenges package's `completeCommunityChallenge` when the goal is reached
//   (it rewards every contributor once; the `pkg-challenges` job is the backstop).
import type { mongoose } from "@hype/db";
import {
	CommunityChallengeContributionModel,
	CommunityChallengeModel,
	CommunityChallengeWeekModel,
	GameCommunityDeltaModel,
	GameCommunityLawModel,
} from "@hype/db";
import type { CommunityServerSection } from "@hype/game-contract";

import type {
	CounterEntryInput,
	CounterWindow,
	EventCtx,
	SectionLoadCtx,
} from "../core/registry";
import { clampDelta, isObjectId, unix } from "./caps";
import { foldSoon, pendingCommunityPoints } from "./community-fold";
import { filterOf } from "./law";

type Id = mongoose.Types.ObjectId;

/** Current week: latest one not expired yet (legacy ORDER BY id DESC LIMIT 1). */
async function currentWeek(now: Date) {
	return await CommunityChallengeWeekModel.findOne(
		{ expiresAt: { $gte: now } },
		{ challengeId: 1, expiresAt: 1, goal: 1, progress: 1, week: 1 }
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
		CommunityChallengeModel.findById(week.challengeId, { name: 1 }).lean(),
		lawOf(week.challengeId),
		pendingCommunityPoints(week._id),
	]);
	return {
		week: {
			expiresAt: unix(week.expiresAt),
			filter: filterOf({ filter: law?.filter }),
			goal: week.goal,
			id: String(week._id),
			module: law?.module ?? "",
			name: challenge?.name ?? "Community Challenge",
			number: week.week,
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
		{ points: 1 }
	).lean();
	return {
		contribution: Math.floor(row?.points ?? 0),
		weekId: String(week._id),
	};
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
						{ challengeId: 1, expiresAt: 1, goal: 1, progress: 1, status: 1 },
						{ session: ctx.session }
					).lean()
				: null;
		// Points earned before the week expired still count when flushed late.
		if (!week || week.expiresAt.getTime() <= ctx.occurredAt.getTime()) {
			ignored.push(entry.key);
			continue;
		}
		const law = await lawOf(week.challengeId, ctx.session);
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
					projection: { points: 1 },
					returnDocument: "after",
					session: ctx.session,
					upsert: true,
				}
			).lean();
		ctx.hot(
			steamId,
			"community.contribution",
			Math.floor(contribution?.points ?? 0)
		);
		const weekKey = String(week._id);
		ctx.afterCommit(async () => {
			await foldSoon(weekKey);
		});
	}
	return { ignored };
}
