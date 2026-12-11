// Shared eligibility checks and write helpers for activating challenge sets
// (accept / re-enable / event codes): the active-challenge cap, set
// prerequisites, the per-user fence that serialises activations, and the row
// insert.
import type { mongoose } from "@hype/db";
import {
	ChallengeModel,
	ChallengeRequirementModel,
	ChallengeSetModel,
	ChallengeUserStateModel,
	MAX_ACTIVE_CHALLENGES,
	UserChallengeModel,
} from "@hype/db";

import type { Actor } from "./activation";
import { ChallengeError } from "./errors";

type Id = mongoose.Types.ObjectId;
type ClientSession = mongoose.ClientSession;

export const TX_RETRIES = 25;

/**
 * Number of the user's active challenges in sets that have not expired
 * (legacy counter shown as "Active (n/60)").
 */
export async function countActiveChallenges(
	userId: Id | string,
	now = new Date(),
	session?: ClientSession
): Promise<number> {
	const setIds = await UserChallengeModel.distinct("setId", {
		status: "active",
		userId,
	}).session(session ?? null);
	if (setIds.length === 0) {
		return 0;
	}
	const live = await ChallengeSetModel.find(
		{
			_id: { $in: setIds },
			$or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
		},
		{ _id: 1 }
	)
		.session(session ?? null)
		.lean();
	if (live.length === 0) {
		return 0;
	}
	return UserChallengeModel.countDocuments({
		setId: { $in: live.map((s) => s._id) },
		status: "active",
		userId,
	}).session(session ?? null);
}

/**
 * Prerequisite sets of `setId` that the user has not finished. A required set
 * is finished when every challenge in it has a completed row for the user.
 * Returns the unmet required set ids (empty = unlocked).
 */
export async function unmetRequirements(
	userId: Id | string,
	setId: Id | string,
	session?: ClientSession
): Promise<Id[]> {
	const requirements = await ChallengeRequirementModel.find(
		{ setId },
		{ requiredSetId: 1 }
	)
		.session(session ?? null)
		.lean();
	if (requirements.length === 0) {
		return [];
	}
	const requiredSetIds = requirements.map((r) => r.requiredSetId);
	const [challenges, completed] = await Promise.all([
		ChallengeModel.find({ setId: { $in: requiredSetIds } }, { setId: 1 })
			.session(session ?? null)
			.lean(),
		UserChallengeModel.find(
			{ setId: { $in: requiredSetIds }, status: "completed", userId },
			{ challengeId: 1 }
		)
			.session(session ?? null)
			.lean(),
	]);
	const done = new Set(completed.map((c) => String(c.challengeId)));
	const unmet = new Set<string>();
	for (const challenge of challenges) {
		if (!done.has(String(challenge._id))) {
			unmet.add(String(challenge.setId));
		}
	}
	return requiredSetIds.filter((id) => unmet.has(String(id)));
}

/** Bump the per-user fence so concurrent activations serialise (write conflict → retry). */
export async function fence(userId: Id | string, session: ClientSession) {
	await ChallengeUserStateModel.updateOne(
		{ userId },
		{ $inc: { version: 1 } },
		{ session }
	);
}

export async function ensureFenceDoc(userId: Id | string) {
	try {
		await ChallengeUserStateModel.updateOne(
			{ userId },
			{ $setOnInsert: { version: 0 } },
			{ upsert: true }
		);
	} catch (error) {
		if ((error as { code?: number }).code !== 11_000) {
			throw error;
		}
	}
}

export async function insertRows(
	actor: Actor,
	setId: Id,
	challengeIds: Id[],
	now: Date,
	session: ClientSession
) {
	try {
		await UserChallengeModel.insertMany(
			challengeIds.map((challengeId) => ({
				challengeId,
				receivedAt: now,
				setId,
				status: "active",
				steamId: actor.steamId,
				userId: actor.userId,
			})),
			{ ordered: true, session }
		);
	} catch (error) {
		if ((error as { code?: number }).code === 11_000) {
			throw new ChallengeError("ALREADY_ACCEPTED", { cause: error });
		}
		throw error;
	}
}

export async function assertCapacity(
	userId: Id | string,
	adding: number,
	now: Date,
	session: ClientSession
) {
	const active = await countActiveChallenges(userId, now, session);
	if (active + adding > MAX_ACTIVE_CHALLENGES) {
		throw new ChallengeError("LIMIT_EXCEEDED");
	}
	return active;
}
