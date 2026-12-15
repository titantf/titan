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
import {
	REFERRAL_CLAIM_WINDOW_MS,
	REFERRAL_MIN_LEVEL,
	REFERRAL_MIN_PLAY_SECONDS,
} from "./referral-rules";

export { REFERRAL_CLAIM_WINDOW_MS } from "./referral-rules";

type ObjectId = mongoose.Types.ObjectId;
const LEGACY_ID_RE = /^\d{1,10}$/;

export type ReferralClaimError =
	| "INVALID_CODE"
	| "SELF_REFERRAL"
	| "NOT_NEW_ACCOUNT"
	| "ALREADY_REFERRED";

const REFERRAL_ERROR_STATUS = {
	ALREADY_REFERRED: 409,
	INVALID_CODE: 400,
	NOT_NEW_ACCOUNT: 403,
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

/** Resolve `?ref=` (legacy numeric user id or SteamID64) to the referrer profile. */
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

/**
 * Record a referral: a Referral row in state "waiting" (unique per referred
 * user → one claim per account) and a notification to each side, in one
 * transaction. NOTHING is paid here. Both sides are paid later, once, by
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
		throw new ReferralError("Unknown referral code", { code: "INVALID_CODE" });
	}
	if (
		String(referrer.userId) === String(referred.userId) ||
		referrer.steamId === referred.steamId
	) {
		throw new ReferralError("You cannot refer yourself", {
			code: "SELF_REFERRAL",
		});
	}
	const { createdAt } = referred as { createdAt?: Date };
	const isNew =
		referred.legacyId === undefined &&
		createdAt instanceof Date &&
		now.getTime() - createdAt.getTime() <= REFERRAL_CLAIM_WINDOW_MS;
	if (!isNew) {
		throw new ReferralError("Referral links only apply to new accounts", {
			code: "NOT_NEW_ACCOUNT",
		});
	}

	try {
		return await withTransaction(async (session) => {
			const [referral] = await ReferralModel.create(
				[
					{
						createdAt: now,
						referredId: referred.userId,
						referredSteamId: referred.steamId,
						referrerId: referrer.userId,
						referrerSteamId: referrer.steamId,
						rewardGems: REFERRAL_REWARD_GEMS,
						status: "waiting",
					},
				],
				{ session }
			);
			const bar = `level ${REFERRAL_MIN_LEVEL} and ${REFERRAL_MIN_PLAY_SECONDS / 3600} hours of play on Titan servers`;
			const reward = REFERRAL_REWARD_GEMS.toLocaleString("en-US");
			await notify(
				{
					category: "support",
					href: "/referrals",
					message: `A new player joined through your referral link. You both receive ${reward} gems once they reach ${bar}.`,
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
					message: `Thank you for signing up through a referral link. You and the player who referred you receive ${reward} gems each once you reach ${bar}.`,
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
				referralId: String(referral?._id),
				state: "waiting" as const,
			};
		});
	} catch (error) {
		if ((error as { code?: number }).code === 11_000) {
			throw new ReferralError("Referral already claimed", {
				cause: error,
				code: "ALREADY_REFERRED",
			});
		}
		throw error;
	}
}
