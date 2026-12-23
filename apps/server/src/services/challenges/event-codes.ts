// Event codes (challenges.php ?code= / submit_event_code).
import type { ActivationResult } from "@hype/contracts/challenges";
import {
	ChallengeModel,
	ChallengeSetModel,
	MAX_ACTIVE_CHALLENGES,
	UserChallengeModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import type { Actor } from "./activation";
import {
	countActiveChallenges,
	countActiveEventChallenges,
	ensureFenceDoc,
	fence,
	insertRows,
	TX_RETRIES,
	unmetRequirements,
} from "./eligibility";
import { ChallengeError } from "./errors";
import { isExpired, normalizeEventCode, unlockTime } from "./rules";

/**
 * Redeem an event code (challenges.php ?code= / submit_event_code): unlocks a
 * code-gated set for the user and consumes one use when the set is limited.
 *
 * Legacy order: unknown → prerequisites → already owned → not yet unlocked →
 * expired → no uses left. Hardening: the use counter is decremented with a
 * conditional update in the same transaction as the grant (legacy raced), the
 * duplicate-ownership check always runs, and the 60 cap applies to the
 * active challenges of event sets (sets that start on their own do not count).
 */
export async function redeemEventCode(
	actor: Actor,
	rawCode: string,
	now = new Date()
): Promise<ActivationResult> {
	const code = normalizeEventCode(rawCode);
	if (code === "") {
		throw new ChallengeError("CODE_MISSING");
	}
	await ensureFenceDoc(actor.userId);
	return withTransaction(
		async (session) => {
			await fence(actor.userId, session);
			const set = await ChallengeSetModel.findOne({ code, enabled: true })
				.session(session)
				.lean();
			const challenges = set
				? await ChallengeModel.find({ setId: set._id }, { _id: 1 })
						.sort({ _id: 1 })
						.session(session)
						.lean()
				: [];
			if (!set || challenges.length === 0) {
				throw new ChallengeError("CODE_NOT_FOUND");
			}
			const unmet = await unmetRequirements(actor.userId, set._id, session);
			if (unmet.length > 0) {
				throw new ChallengeError("REQUIREMENTS_UNMET", {
					message:
						"You have not completed one or more of the required campaign contracts to unlock this.",
				});
			}
			const owned = await UserChallengeModel.exists({
				setId: set._id,
				userId: actor.userId,
			}).session(session);
			if (owned) {
				throw new ChallengeError("ALREADY_UNLOCKED");
			}
			if (now.getTime() <= unlockTime(set.unlockAt)) {
				throw new ChallengeError("CODE_NOT_UNLOCKED");
			}
			if (isExpired(set, now)) {
				throw new ChallengeError("CODE_EXPIRED");
			}
			if (set.uses > 0) {
				const consumed = await ChallengeSetModel.updateOne(
					{ _id: set._id, usesRemaining: { $gt: 0 } },
					{ $inc: { usesRemaining: -1 } },
					{ session }
				);
				if (consumed.modifiedCount !== 1) {
					throw new ChallengeError("CODE_EXHAUSTED");
				}
			}
			const active = await countActiveEventChallenges(
				actor.userId,
				now,
				session
			);
			if (active + challenges.length > MAX_ACTIVE_CHALLENGES) {
				throw new ChallengeError("LIMIT_EXCEEDED", {
					message: `This code would take you over ${MAX_ACTIVE_CHALLENGES} event goals. Finish one of your event campaigns first.`,
				});
			}
			await insertRows(
				actor,
				set._id,
				challenges.map((c) => c._id),
				now,
				session
			);
			return {
				activeCount: await countActiveChallenges(actor.userId, now, session),
				categoryId: String(set.categoryId),
				setId: String(set._id),
				setName: set.name,
				status: "redeemed" as const,
			};
		},
		{ maxRetries: TX_RETRIES }
	);
}
