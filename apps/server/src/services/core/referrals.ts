import { DomainError } from "@hype/contracts/errors";
import {
	type mongoose,
	ProfileModel,
	REFERRAL_REWARD_GEMS,
	ReferralModel,
} from "@hype/db";
import { isSteamId64 } from "@hype/db/lib/steamid";
import { withTransaction } from "@hype/db/lib/tx";

import { notify } from "./notifications";
import { openAgain } from "./referral-reopen";
import { paidCounts } from "./referral-rewards";
import {
	REFERRAL_MAX_PAID_TOTAL,
	REFERRAL_MIN_LEVEL,
	REFERRAL_MIN_PLAY_SECONDS,
} from "./referral-rules";
import { mayClaimReferral } from "./referral-window";

type ObjectId = mongoose.Types.ObjectId;
const LEGACY_ID_RE = /^\d{1,10}$/;

export type ReferralClaimError =
	| "INVALID_CODE"
	| "SELF_REFERRAL"
	| "NOT_NEW_ACCOUNT"
	| "ALREADY_REFERRED"
	| "REFERRER_FULL";

const REFERRAL_ERROR_STATUS = {
	ALREADY_REFERRED: 409,
	INVALID_CODE: 400,
	NOT_NEW_ACCOUNT: 403,
	REFERRER_FULL: 409,
	SELF_REFERRAL: 400,
} as const satisfies Record<ReferralClaimError, number>;

/** Rendered by the global onError with the domain code as `error.code`. */
export class ReferralError extends DomainError {
	declare readonly code: ReferralClaimError;
	constructor(
		message: string,
		options: { cause?: unknown; code: ReferralClaimError }
	) {
		super(
			REFERRAL_ERROR_STATUS[options.code],
			options.code,
			message,
			undefined,
			{ cause: options.cause }
		);
		this.name = "ReferralError";
	}
}

/** Public referral code of a profile: legacy numeric id when imported, else SteamID64. */
export const referralCodeOf = (profile: {
	legacyId?: unknown;
	steamId: string;
}): string =>
	typeof profile.legacyId === "number"
		? String(profile.legacyId)
		: profile.steamId;

/** Resolve an invite code (legacy numeric user id or SteamID64) to the referrer profile. */
export function findReferrer(code: string) {
	if (isSteamId64(code)) {
		return ProfileModel.findOne({ steamId: code }).lean();
	}
	if (LEGACY_ID_RE.test(code)) {
		return ProfileModel.findOne({ legacyId: Number(code) }).lean();
	}
	return Promise.resolve(null);
}

interface ClaimInput {
	code: string;
	now?: Date;
	userId: string | ObjectId;
}

/** Refuses a claim when the referrer already named this player as theirs. */
async function refuseReverse(
	referredSteamId: string,
	referrerSteamId: string,
	session: mongoose.ClientSession | null = null
) {
	const reverse = await ReferralModel.exists({
		referredSteamId: referrerSteamId,
		referrerSteamId: referredSteamId,
	}).session(session);
	if (reverse) {
		throw new ReferralError("You invited this player yourself", {
			code: "SELF_REFERRAL",
		});
	}
}

/**
 * Record a referral: a Referral row in state "waiting" (unique per referred
 * user → one claim per account) and a notification to each side, in one
 * transaction. A referral that was reopened, because the first referrer deleted
 * their account, takes the new one instead. NOTHING is paid here. Both sides are paid later, once, by
 * `./referral-rewards` when the referred account has reached the bar.
 * `gems` in the result is the size of that later reward.
 */
export async function claimReferral({
	code,
	userId,
	now = new Date(),
}: ClaimInput) {
	const referred = await ProfileModel.findOne({ userId }).lean();
	if (!referred) {
		throw new ReferralError("Profile not found", { code: "NOT_NEW_ACCOUNT" });
	}
	const referrer = await findReferrer(code.trim());
	if (!referrer) {
		throw new ReferralError("No player has this code", {
			code: "INVALID_CODE",
		});
	}
	if (
		String(referrer.userId) === String(referred.userId) ||
		referrer.steamId === referred.steamId
	) {
		throw new ReferralError("You cannot invite yourself", {
			code: "SELF_REFERRAL",
		});
	}
	await refuseReverse(referred.steamId, referrer.steamId);
	if (!(await mayClaimReferral(referred, now))) {
		throw new ReferralError("Only a new player can say who invited them", {
			code: "NOT_NEW_ACCOUNT",
		});
	}
	// The total cap never frees up, so this claim could only end unpaid. The
	// player keeps their one claim for somebody else who told them about us.
	const { total } = await paidCounts(referrer.steamId, now);
	const { steamId: referredSteamId } = referred;
	if (
		total >= REFERRAL_MAX_PAID_TOTAL &&
		!(await ReferralModel.exists({
			referredSteamId,
			status: { $ne: "reopened" },
		}))
	) {
		throw new ReferralError(
			`This player already got all ${REFERRAL_MAX_PAID_TOTAL} referral rewards an account can get, so neither of you would get gems. If another player invited you too, name them.`,
			{ code: "REFERRER_FULL" }
		);
	}

	try {
		return await withTransaction(async (session) => {
			const named = {
				referrerId: referrer.userId,
				referrerSteamId: referrer.steamId,
				rewardGems: REFERRAL_REWARD_GEMS,
				status: "waiting" as const,
			};
			const reopened = await ReferralModel.findOneAndUpdate(
				openAgain(referredSteamId, now),
				{ $set: named },
				{ projection: { _id: 1 }, session }
			).lean();
			const [created] = reopened
				? [reopened]
				: await ReferralModel.create(
						[
							{
								...named,
								createdAt: now,
								referredId: referred.userId,
								referredSteamId,
							},
						],
						{ session }
					);
			// Both directions between two accounts write one profile, so of two
			// claims at the same moment the second retries and sees the first.
			const shared =
				referred.steamId < referrer.steamId
					? referred.steamId
					: referrer.steamId;
			await ProfileModel.updateOne(
				{ steamId: shared },
				{ $currentDate: { updatedAt: true } },
				{ session, timestamps: false }
			);
			await refuseReverse(referred.steamId, referrer.steamId, session);
			const bar = `level ${REFERRAL_MIN_LEVEL} and ${REFERRAL_MIN_PLAY_SECONDS / 3600} hours of play on Titan servers`;
			const reward = REFERRAL_REWARD_GEMS.toLocaleString("en-US");
			await notify(
				{
					category: "support",
					href: "/referrals",
					message: `A new player says you invited them. You both receive ${reward} gems once they reach ${bar}.`,
					recipientId: referrer.userId,
					senderId: referred.userId,
					title: "New referral",
					type: "referral.waiting",
				},
				session
			);
			await notify(
				{
					category: "support",
					href: "/referrals",
					message: `Thank you for telling us who invited you. You and the player who invited you receive ${reward} gems each once you reach ${bar}.`,
					recipientId: referred.userId,
					senderId: referrer.userId,
					title: "Referral recorded",
					type: "referral.waiting",
				},
				session
			);
			return {
				gems: REFERRAL_REWARD_GEMS,
				paid: false,
				referralId: String(created?._id),
				state: "waiting" as const,
			};
		});
	} catch (error) {
		if ((error as { code?: number }).code === 11_000) {
			throw new ReferralError("You already said who invited you", {
				cause: error,
				code: "ALREADY_REFERRED",
			});
		}
		throw error;
	}
}
