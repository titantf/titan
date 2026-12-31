// Coupons / promo codes (promotions.php) and staff code creation (edit.php).
import {
	CouponClaimModel,
	CouponModel,
	type CouponRewardType,
	PLUS_MONTH_MS,
	ProfileModel,
} from "@hype/db";
import { randomHex } from "@hype/db/lib/fair";
import { withTransaction } from "@hype/db/lib/tx";
import { applyDeltas } from "@hype/db/lib/wallet";
import { comebackBreak, usedComeback } from "./comeback";
import { CommerceError, isDuplicateKey } from "./errors";
import { extendPlus, isLifetime, notifyPlusRenewed } from "./plus";
import type { ClientSession, ObjectId } from "./types";
import { getProfileByUserId } from "./users";

type Id = string | ObjectId;

export interface CouponReward {
	/** gems: count; credits: cents; plus: months. */
	amount: number;
	type: CouponRewardType;
}

const GEMS_REWARD = /^\s*([\d,]+)\s+Gems\s*$/i;
const CREDITS_REWARD = /^\s*\$\s*([\d,]+(?:\.\d{1,2})?)\s*$/;
const PLUS_REWARD = /^\s*(\d+)\s+Month\(s\)\s+Titan Plus\s*$/i;

/**
 * Parse the legacy free-text reward: "<n> Gems", "$<n>", "<n> Month(s) Titan Plus".
 * Returns null for anything else (legacy would have run broken SQL).
 */
export function parseCouponReward(text: string): CouponReward | null {
	const gems = GEMS_REWARD.exec(text);
	if (gems?.[1]) {
		return { amount: Number(gems[1].replaceAll(",", "")), type: "gems" };
	}
	const credits = CREDITS_REWARD.exec(text);
	if (credits?.[1]) {
		return {
			amount: Math.round(Number(credits[1].replaceAll(",", "")) * 100),
			type: "credits",
		};
	}
	const plus = PLUS_REWARD.exec(text);
	if (plus?.[1]) {
		return { amount: Number(plus[1]), type: "plus" };
	}
	return null;
}

/** Display text for a structured reward (legacy format). */
export function rewardText(reward: CouponReward): string {
	switch (reward.type) {
		case "gems":
			return `${reward.amount.toLocaleString("en-US")} Gems`;
		case "credits":
			return `$${(reward.amount / 100).toLocaleString("en-US", {
				maximumFractionDigits: 2,
				minimumFractionDigits: reward.amount % 100 === 0 ? 0 : 2,
			})}`;
		default:
			return `${reward.amount} Month(s) Titan Plus`;
	}
}

interface CouponDoc {
	_id: ObjectId;
	/** Comeback code: the days the player must have been away (0 = everyone). */
	awayDays?: number;
	code: string;
	comments?: string;
	disabledAt?: Date | null;
	expiresAt?: Date | null;
	kind?: string;
	rewardAmount: number;
	rewardText?: string;
	rewardType: CouponRewardType;
	uses: number;
	usesRemaining: number;
	validFrom?: Date;
}

export type RedeemErrorCode =
	| "EXPIRED"
	| "ALREADY_USED"
	| "NO_USES_LEFT"
	| "DISABLED"
	| "NOT_AWAY"
	| "COMEBACK_USED"
	| "PLUS_LIFETIME";

const REDEEM_ERRORS: Record<
	RedeemErrorCode,
	{ status: 400 | 409; message: string }
> = {
	ALREADY_USED: {
		message: "You have already used this promo code.",
		status: 409,
	},
	COMEBACK_USED: {
		message: "You already used a comeback code since your last break.",
		status: 409,
	},
	DISABLED: { message: "This promo code is switched off.", status: 400 },
	EXPIRED: { message: "This promo code has expired.", status: 400 },
	NOT_AWAY: {
		message: "This code is only for players coming back after a long break.",
		status: 400,
	},
	NO_USES_LEFT: {
		message: "This promo code has no uses remaining.",
		status: 400,
	},
	PLUS_LIFETIME: {
		message:
			"You already have lifetime Titan+, so this code adds nothing. It was not used.",
		status: 409,
	},
};

const isRedeemError = (code: string): code is RedeemErrorCode =>
	Object.hasOwn(REDEEM_ERRORS, code);

/** Stops a redeem inside its transaction; `tryRedeem` reports the code. */
const refuse = (code: RedeemErrorCode) =>
	new CommerceError(
		REDEEM_ERRORS[code].status,
		code,
		REDEEM_ERRORS[code].message
	);

/** A comeback code needs a break that long, and works once per return. */
async function assertComeback(
	coupon: CouponDoc,
	userId: Id,
	now: Date,
	session: ClientSession
): Promise<void> {
	const away = await comebackBreak(userId, coupon.awayDays ?? 0, now, session);
	if (!away) {
		throw refuse("NOT_AWAY");
	}
	if (await usedComeback(userId, coupon._id, away, session)) {
		throw refuse("COMEBACK_USED");
	}
}

/** Lifetime Titan+ can not get longer: the code would be used up for nothing. */
async function assertPlusAdds(
	userId: Id,
	session: ClientSession
): Promise<void> {
	const profile = await ProfileModel.findOne(
		{ userId },
		{ plusUntil: 1 },
		{ session }
	).lean<{ plusUntil?: Date | null }>();
	if (isLifetime(profile?.plusUntil)) {
		throw refuse("PLUS_LIFETIME");
	}
}

/** Apply the reward to the user's wallet / Titan+ inside `session`. */
export async function applyCouponReward(
	userId: Id,
	reward: CouponReward,
	ref: { id: string; type: string },
	session: ClientSession
): Promise<{ plusUntil?: string }> {
	if (reward.amount <= 0) {
		return {};
	}
	if (reward.type === "plus") {
		const until = await extendPlus(
			userId,
			reward.amount * PLUS_MONTH_MS,
			session
		);
		await notifyPlusRenewed(userId, until, session);
		return { plusUntil: until.toISOString() };
	}
	await applyDeltas(
		userId,
		{ [reward.type]: reward.amount },
		{ reason: "coupon.redeem", ref, session }
	);
	return {};
}

async function tryRedeem(
	coupon: CouponDoc,
	userId: Id,
	steamId: string,
	now: Date
) {
	if (coupon.disabledAt) {
		return { error: "DISABLED" as const };
	}
	if (coupon.expiresAt && now >= coupon.expiresAt) {
		return { error: "EXPIRED" as const };
	}
	const comeback = (coupon.awayDays ?? 0) > 0;
	try {
		return await withTransaction(async (session) => {
			await CouponClaimModel.create(
				[
					{
						claimedAt: now,
						...(comeback ? { comeback } : {}),
						couponId: coupon._id,
						steamId,
						userId,
					},
				],
				{ session }
			);
			if (comeback) {
				await assertComeback(coupon, userId, now, session);
			}
			// Staff may have switched the code off or moved its expiry since it
			// was read: the row as it is inside this transaction decides.
			const live = await CouponModel.findOne(
				{ _id: coupon._id },
				{ disabledAt: 1, expiresAt: 1 },
				{ session }
			).lean<Pick<CouponDoc, "disabledAt" | "expiresAt">>();
			if (!live || live.disabledAt) {
				throw refuse("DISABLED");
			}
			if (live.expiresAt && now >= live.expiresAt) {
				throw refuse("EXPIRED");
			}
			if (coupon.rewardType === "plus") {
				await assertPlusAdds(userId, session);
			}
			if (coupon.uses > 0) {
				const left = await CouponModel.findOneAndUpdate(
					{ _id: coupon._id, usesRemaining: { $gt: 0 } },
					{ $inc: { usesRemaining: -1 } },
					{ session }
				);
				if (!left) {
					throw refuse("NO_USES_LEFT");
				}
			}
			const result = await applyCouponReward(
				userId,
				{ amount: coupon.rewardAmount, type: coupon.rewardType },
				{ id: String(coupon._id), type: "Coupon" },
				session
			);
			return {
				error: null,
				reward:
					coupon.rewardText ||
					rewardText({ amount: coupon.rewardAmount, type: coupon.rewardType }),
				...result,
			};
		});
	} catch (error) {
		if (isDuplicateKey(error)) {
			return { error: "ALREADY_USED" as const };
		}
		if (error instanceof CommerceError && isRedeemError(error.code)) {
			return { error: error.code };
		}
		throw error;
	}
}

/**
 * promotions.php: redeem a code. Rows sharing the code are tried in order; the
 * first successful claim wins, otherwise the last row's error is reported.
 * Exactly-once per (coupon, user) via a unique index; uses are decremented
 * with a `$gt: 0` guard.
 */
export async function redeemCoupon(userId: Id, code: string, now = new Date()) {
	const profile = await getProfileByUserId(userId);
	const coupons = await CouponModel.find({
		code: code.trim(),
		validFrom: { $lte: now },
	})
		.sort({ _id: 1 })
		.lean<CouponDoc[]>();
	if (!coupons.length) {
		throw new CommerceError(
			404,
			"INVALID_CODE",
			"This promo code does not exist. Capital letters count."
		);
	}
	let last: RedeemErrorCode = "EXPIRED";
	for (const coupon of coupons) {
		// biome-ignore lint/performance/noAwaitInLoops: rows are tried in order; stop at first success
		const result = await tryRedeem(coupon, userId, profile.steamId, now);
		if (!result.error) {
			return result;
		}
		last = result.error;
	}
	throw refuse(last);
}

/** Redeem history: claims joined with coupons, newest first. */
export async function redeemHistory(userId: Id, limit = 100) {
	const claims = await CouponClaimModel.find({ userId })
		.sort({ _id: -1 })
		.limit(limit)
		.lean<
			{
				_id: ObjectId;
				claimedAt: Date;
				couponId: ObjectId;
				legacyId?: unknown;
			}[]
		>();
	const coupons = await CouponModel.find({
		_id: { $in: claims.map((c) => c.couponId) },
	}).lean<CouponDoc[]>();
	const byId = new Map(coupons.map((c) => [String(c._id), c]));
	return claims.map((c) => {
		const coupon = byId.get(String(c.couponId));
		return {
			claimedAt: c.claimedAt.toISOString(),
			code: coupon?.code ?? "",
			// On a promo code this is the note staff typed for themselves; on a
			// gift card it is our own line about the card.
			comments: coupon?.kind === "giftcard" ? (coupon.comments ?? "") : "",
			id: String(c._id),
			legacyId: typeof c.legacyId === "number" ? c.legacyId : null,
			reward: coupon
				? coupon.rewardText ||
					rewardText({ amount: coupon.rewardAmount, type: coupon.rewardType })
				: "",
		};
	});
}

export interface CreateCouponInput {
	/** Comeback code: the days the player must have been away (0 = everyone). */
	awayDays?: number;
	code: string;
	comments: string;
	createdById?: Id;
	kind?: "promo" | "giftcard";
	paymentOrderId?: Id;
	purchasedById?: Id;
	reward: CouponReward;
	uses: number;
	/** 0 = never expires. */
	validSeconds: number;
}

export async function createCoupon(
	input: CreateCouponInput,
	session?: ClientSession | null,
	now = new Date()
) {
	const code = input.code.trim();
	// Imported legacy rows have no codeKey, so the unique index alone does not
	// see them: a reused legacy code would let one user redeem it per row.
	if (await CouponModel.exists({ code }).session(session ?? null)) {
		throw new CommerceError(409, "COUPON_EXISTS", "Coupon already exists");
	}
	const [doc] = await CouponModel.create(
		[
			{
				awayDays: input.awayDays ?? 0,
				code,
				codeKey: code,
				comments: input.comments,
				createdById: input.createdById,
				expiresAt: input.validSeconds
					? new Date(now.getTime() + input.validSeconds * 1000)
					: null,
				kind: input.kind ?? "promo",
				paymentOrderId: input.paymentOrderId,
				purchasedById: input.purchasedById,
				rewardAmount: input.reward.amount,
				rewardText: rewardText(input.reward),
				rewardType: input.reward.type,
				uses: input.uses,
				usesRemaining: input.uses,
				validFrom: now,
				validSeconds: input.validSeconds,
			},
		],
		{ session }
	);
	return doc;
}

/** Random gift-card code, e.g. GIFT-3F9A-0B7C-11D2. */
export const generateGiftCode = (): string =>
	`GIFT-${randomHex(6).toUpperCase().match(/.{4}/g)?.join("-")}`;

export async function listCoupons(limit = 200) {
	const rows = await CouponModel.find({})
		.sort({ _id: -1 })
		.limit(limit)
		.lean<
			(CouponDoc & { kind?: string; validSeconds?: number; createdAt?: Date })[]
		>();
	return rows.map((c) => ({
		code: c.code,
		comments: c.comments ?? "",
		createdAt: c.createdAt?.toISOString() ?? null,
		expiresAt: c.expiresAt?.toISOString() ?? null,
		id: String(c._id),
		kind: c.kind ?? "promo",
		reward:
			c.rewardText ||
			rewardText({ amount: c.rewardAmount, type: c.rewardType }),
		uses: c.uses,
		usesRemaining: c.usesRemaining,
		validSeconds: c.validSeconds ?? 0,
	}));
}
