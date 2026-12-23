// Accept / re-enable / disable challenge sets and redeem event codes.
// Ports accept_challenge.php (+ the buggy duplicate disable.php),
// disable_challenge.php and the event-code branch of challenges.php.
import type { ActivationResult } from "@hype/contracts/challenges";
import {
	ChallengeModel,
	ChallengeSetModel,
	type mongoose,
	UserChallengeModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import {
	assertCapacity,
	countActiveChallenges,
	ensureFenceDoc,
	fence,
	insertRows,
	TX_RETRIES,
	unmetRequirements,
} from "./eligibility";
import { ChallengeError } from "./errors";
import { isEventSet, isExpired, isUnlocked } from "./rules";

type Id = mongoose.Types.ObjectId;
type ClientSession = mongoose.ClientSession;

export type { ActivationResult } from "@hype/contracts/challenges";

export {
	countActiveChallenges,
	unmetRequirements,
} from "./eligibility";
export { redeemEventCode } from "./event-codes";

export interface Actor {
	steamId: string;
	userId: Id | string;
}

/**
 * Accept a public set, or re-enable a set the user disabled earlier
 * (accept_challenge.php). Order of checks follows legacy:
 * set unlocked → capacity (≤ 60 active) → re-enable | already accepted →
 * prerequisites → insert one row per challenge.
 *
 * Hardening vs legacy: event sets cannot be accepted by id (legacy let anyone
 * bypass the code and its use limit; the campaign of an event is unlocked on
 * the event's server), expired sets are rejected, and
 * everything runs in one transaction fenced per user.
 */
export async function acceptSet(
	actor: Actor,
	setId: Id | string,
	now = new Date()
): Promise<ActivationResult> {
	await ensureFenceDoc(actor.userId);
	return withTransaction(
		async (session) => {
			await fence(actor.userId, session);
			const set = await ChallengeSetModel.findById(setId)
				.session(session)
				.lean();
			if (!(set && isUnlocked(set, now))) {
				throw new ChallengeError("SET_UNAVAILABLE");
			}
			const rows = await UserChallengeModel.find(
				{ setId: set._id, userId: actor.userId },
				{ status: 1 }
			)
				.session(session)
				.lean();
			const disabledCount = rows.filter((r) => r.status === "disabled").length;
			const status =
				disabledCount > 0
					? await reenableRows(actor, set._id, disabledCount, now, session)
					: await acceptNew(actor, set, rows.length > 0, now, session);
			return {
				activeCount: await countActiveChallenges(actor.userId, now, session),
				categoryId: String(set.categoryId),
				setId: String(set._id),
				setName: set.name,
				status,
			};
		},
		{ maxRetries: TX_RETRIES }
	);
}

/** Re-enable a disabled set (no prerequisite check: they held when accepted). */
async function reenableRows(
	actor: Actor,
	setId: Id,
	disabledCount: number,
	now: Date,
	session: ClientSession
): Promise<ActivationResult["status"]> {
	await assertCapacity(actor.userId, disabledCount, now, session);
	await UserChallengeModel.updateMany(
		{ setId, status: "disabled", userId: actor.userId },
		{ $set: { status: "active" } },
		{ session }
	);
	return "reenabled";
}

async function acceptNew(
	actor: Actor,
	set: { _id: Id; code: string; eventId?: Id | null; expiresAt?: Date | null },
	owned: boolean,
	now: Date,
	session: ClientSession
): Promise<ActivationResult["status"]> {
	if (owned) {
		throw new ChallengeError("ALREADY_ACCEPTED");
	}
	if (isExpired(set, now) || isEventSet(set)) {
		throw new ChallengeError("SET_UNAVAILABLE");
	}
	const challenges = await ChallengeModel.find({ setId: set._id }, { _id: 1 })
		.sort({ _id: 1 })
		.session(session)
		.lean();
	if (challenges.length === 0) {
		throw new ChallengeError("SET_UNAVAILABLE");
	}
	await assertCapacity(actor.userId, challenges.length, now, session);
	const unmet = await unmetRequirements(actor.userId, set._id, session);
	if (unmet.length > 0) {
		throw new ChallengeError("REQUIREMENTS_UNMET");
	}
	await insertRows(
		actor,
		set._id,
		challenges.map((c) => c._id),
		now,
		session
	);
	return "accepted";
}

/**
 * Disable (abandon) an accepted set: active rows → disabled; progress is kept
 * (disable_challenge.php).
 */
export function disableSet(
	actor: Actor,
	setId: Id | string,
	now = new Date()
): Promise<ActivationResult> {
	return withTransaction(
		async (session) => {
			const set = await ChallengeSetModel.findById(setId)
				.session(session)
				.lean();
			if (!set) {
				throw new ChallengeError("NOT_ACCEPTED");
			}
			const rows = await UserChallengeModel.find(
				{ setId: set._id, userId: actor.userId },
				{ status: 1 }
			)
				.session(session)
				.lean();
			if (rows.length === 0) {
				throw new ChallengeError("NOT_ACCEPTED");
			}
			if (rows.some((r) => r.status === "disabled")) {
				throw new ChallengeError("ALREADY_DISABLED");
			}
			if (rows.every((r) => r.status === "completed")) {
				throw new ChallengeError("ALREADY_COMPLETED");
			}
			await UserChallengeModel.updateMany(
				{ setId: set._id, status: "active", userId: actor.userId },
				{ $set: { status: "disabled" } },
				{ session }
			);
			return {
				activeCount: await countActiveChallenges(actor.userId, now, session),
				categoryId: String(set.categoryId),
				setId: String(set._id),
				setName: set.name,
				status: "disabled" as const,
			};
		},
		{ maxRetries: TX_RETRIES }
	);
}
