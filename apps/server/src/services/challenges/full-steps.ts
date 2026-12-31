// Campaign steps that staff made to ask for less (titantf/titan#6286). A step
// is finished when a point comes in, so a player who already had the new amount
// kept it full and unpaid: for good when each of its goals was full, because the
// game counts no more points for those. The edit leaves a mark on the pack
// (./factory-edit.ts), and this finishes the step for the players it is about.
import {
	ChallengeModel,
	ChallengeSetModel,
	type mongoose,
	UserChallengeModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logEvent } from "../../lib/request-log";
import {
	completionOf,
	OBJECTIVE_FIELDS,
	objectiveGoal,
	objectivesOf,
	type WithObjectives,
} from "../game/challenges-contracts/challenge-objectives";
import { completeChallenge } from "../game/challenges-contracts/challenges";
import { STEP_IN_PLAY } from "../game/challenges-contracts/game-fit";
import { siteCtxIn } from "../game/core/site-ctx";
import { isLive } from "./rules";

type Id = mongoose.Types.ObjectId;

const STEP_FIELDS = { ...OBJECTIVE_FIELDS, name: 1, points: 1 } as const;

interface Step extends WithObjectives {
	_id: Id;
	name: string;
	points: number;
}

export interface FullStepsReport {
	/** Players whose step went wrong: the next run tries again. */
	failed: number;
	finished: number;
	packs: number;
}

/** The rows of players who are on this step and have all it asks for. */
function fullRows(step: Step): Record<string, unknown> {
	const base = { challengeId: step._id, status: "active" };
	const goals = objectivesOf(step).map((objective, n) => ({
		[`objectiveProgress.${n}`]: { $gte: objectiveGoal(objective) },
	}));
	if (goals.length === 0) {
		return {
			...base,
			progress: { $gte: Math.max(1, Math.floor(step.points)) },
		};
	}
	return completionOf(step) === "any"
		? { ...base, $or: goals }
		: { ...base, $and: goals };
}

/** Finishes one step for one player; false when it is not due any more. */
async function finishOne(
	{ rowId, setId, stepId }: { rowId: Id; setId: Id; stepId: Id },
	userId: Id,
	now: Date
): Promise<boolean> {
	return await withTransaction(async (session) => {
		const set = await ChallengeSetModel.findById(
			setId,
			{ enabled: 1, expiresAt: 1, name: 1, unlockAt: 1 },
			{ session }
		).lean();
		const step = await ChallengeModel.findOne(
			{ _id: stepId, ...STEP_IN_PLAY },
			STEP_FIELDS,
			{ session }
		).lean<Step>();
		if (!(set && step && isLive(set, now))) {
			return false;
		}
		// Read again: a game server or a later edit may have been first.
		const filter: Record<string, unknown> = { ...fullRows(step), _id: rowId };
		const row = await UserChallengeModel.exists(filter).session(session);
		if (!row) {
			return false;
		}
		const ctx = await siteCtxIn(
			{
				ledgerRef: { id: setId, type: "ChallengeSet" },
				now,
				type: "site.challenges.fullStep",
				userId,
			},
			session
		);
		if (!ctx) {
			return false;
		}
		await completeChallenge(ctx, userId, {
			challenge: step,
			row: { _id: rowId },
			set: { _id: setId, name: set.name },
		});
		return true;
	});
}

/** Finishes the full steps of one pack for everybody who is on them. */
async function finishPack(
	setId: Id,
	now: Date,
	signal?: AbortSignal
): Promise<{ failed: number; finished: number }> {
	const done = { failed: 0, finished: 0 };
	const steps = await ChallengeModel.find(
		{ setId, ...STEP_IN_PLAY },
		STEP_FIELDS
	).lean<Step[]>();
	for (const step of steps) {
		// biome-ignore lint/performance/noAwaitInLoops: one step after the other, it is a job in the background
		const rows = await UserChallengeModel.find(fullRows(step), {
			userId: 1,
		}).lean();
		for (const { _id, userId } of rows) {
			signal?.throwIfAborted();
			try {
				const ids = { rowId: _id, setId, stepId: step._id };
				// biome-ignore lint/performance/noAwaitInLoops: one small transaction per player
				done.finished += (await finishOne(ids, userId, now)) ? 1 : 0;
			} catch (error) {
				done.failed += 1;
				logEvent(
					"warn",
					{
						action: "challenges.fullStep",
						challengeId: String(step._id),
						userId: String(userId),
					},
					error
				);
			}
		}
	}
	return done;
}

/**
 * Finishes the steps that ask for no more than their players have, and takes
 * the mark off their packs. A pack that is switched off keeps its mark until it
 * is back.
 */
export async function finishFullSteps({
	now = new Date(),
	signal,
}: {
	now?: Date;
	signal?: AbortSignal;
} = {}): Promise<FullStepsReport> {
	const report: FullStepsReport = { failed: 0, finished: 0, packs: 0 };
	const packs = await ChallengeSetModel.find(
		{ enabled: true, fullRecheck: { $gt: new Date(0) } },
		{ fullRecheck: 1 }
	).lean();
	for (const { _id, fullRecheck } of packs) {
		// biome-ignore lint/performance/noAwaitInLoops: one pack after the other, it is a job in the background
		const { failed, finished } = await finishPack(_id, now, signal);
		report.failed += failed;
		report.finished += finished;
		report.packs += 1;
		if (failed === 0) {
			// Not an edit: a form that staff have open stays good. A later edit
			// has a mark of its own.
			await ChallengeSetModel.updateOne(
				{ _id, fullRecheck },
				{ $set: { fullRecheck: null } },
				{ timestamps: false }
			);
		}
	}
	return report;
}
