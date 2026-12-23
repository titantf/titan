// What players finished in the old MvM checklist (`game_mvm_challenges`)
// counts as done in the normal packs that replaced it (#1482,
// ./mvm-packs.ts). Those goals were paid when they were finished, so nothing
// is paid here. An old row is marked (`movedAt`) and kept, never deleted; a
// row whose step does not exist yet waits for the next run. Part of the
// `challenges-ensure-mvm-packs` job.
import {
	ChallengeModel,
	GameMvmChallengeModel,
	type mongoose,
	UserChallengeModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { mvmStepKey } from "./mvm-packs";

type Id = mongoose.Types.ObjectId;

interface Step {
	_id: Id;
	points: number;
	setId: Id;
}

export interface CarryOverResult {
	/** Already done in the new pack: only marked. */
	already: number;
	moved: number;
	/** Old rows that were waiting when the run started. */
	rows: number;
	/** Old rows without a step in the packs; they stay as they are. */
	unknown: number;
}

/** Puts one finished goal on the player's challenges; false when it was there. */
async function markDone(
	old: { firstAt: Date; steamId: string; userId: Id },
	step: Step
): Promise<boolean> {
	try {
		const done = await UserChallengeModel.updateOne(
			{
				challengeId: step._id,
				status: { $ne: "completed" },
				userId: old.userId,
			},
			{
				$set: {
					completedAt: old.firstAt,
					progress: step.points,
					status: "completed",
				},
				$setOnInsert: {
					receivedAt: old.firstAt,
					setId: step.setId,
					steamId: old.steamId,
				},
			},
			{ upsert: true }
		);
		return done.modifiedCount + done.upsertedCount > 0;
	} catch (error) {
		// The completed row is there: the insert half of the upsert met it.
		if (isDuplicateKeyError(error)) {
			return false;
		}
		throw error;
	}
}

/** Safe to repeat: a run that stops half way is taken up by the next. */
export async function carryOverMvmChallenges(
	now = new Date()
): Promise<CarryOverResult> {
	const waiting = await GameMvmChallengeModel.find({ movedAt: null }).lean();
	const out: CarryOverResult = {
		already: 0,
		moved: 0,
		rows: waiting.length,
		unknown: 0,
	};
	if (waiting.length === 0) {
		return out;
	}
	const steps = await ChallengeModel.find(
		{ stepKey: { $in: [...new Set(waiting.map(mvmStepKey))] } },
		{ points: 1, setId: 1, stepKey: 1 }
	).lean();
	const byKey = new Map(steps.map((s) => [s.stepKey, s]));
	for (const old of waiting) {
		const step = byKey.get(mvmStepKey(old));
		if (!step) {
			out.unknown += 1;
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: a row is marked only after its goal is in place
		const moved = await markDone(old, step);
		await GameMvmChallengeModel.updateOne(
			{ _id: old._id },
			{ $set: { movedAt: now } }
		);
		if (moved) {
			out.moved += 1;
		} else {
			out.already += 1;
		}
	}
	return out;
}
