// Titan Plus that is only a staff perk.
//
// `syncRoleGrant` (services/core/roles.ts) raises `Profile.plusUntil` of every
// staff member to the end of their role (the lifetime date for a permanent
// role). That time was never bought or given as Titan Plus, so those players
// are not subscribers. `Profile.plusUntil` alone cannot tell the two apart;
// the rule below does.
//
// A player's Titan Plus is "staff perk only" when ALL of these hold:
//  1. the account has a staff role and an active RoleGrant whose flags give a
//     staff role (`o` mod, `b` admin, `z` root) and do NOT carry the Titan
//     Plus flag `r` (an `r` on the grant is a subscription of their own,
//     imported from the old site);
//  2. they have no live subscription that renews;
//  3. either `plusUntil` is not later than what the grant gives (its expiry,
//     or the lifetime date for a permanent role), or nothing of their own is
//     on record (no Donation, no promotion or trial claim, no Titan Plus
//     coupon claim, no used Titan+ pass). The second half covers a role whose
//     end date was moved earlier after the perk had been applied.
import { staffRoleQuery } from "@hype/auth";
import {
	CouponClaimModel,
	CouponModel,
	DonationModel,
	ItemHistoryModel,
	PLUS_LIFETIME,
	PlusSubscriptionModel,
	ProfileModel,
	PromotionClaimModel,
	RoleGrantModel,
	StoreItemModel,
	UserModel,
} from "@hype/db";

import { isGrantActive, roleFromFlags } from "../core/roles";
import type { ObjectId } from "./types";

type Id = string | ObjectId;

/** Most staff accounts looked at (the team is a few dozen people). */
const STAFF_CAP = 5000;

/** PlusSubscription rows of a live Polar subscription that is not set to cancel. */
export const RENEWING_SUBSCRIPTION = {
	cancelAtPeriodEnd: { $ne: true },
	revokedAt: null,
	status: "active",
} as const;

/** A renewal was refused: the payment provider tries again until it gives up. */
const FAILED_PAYMENT = ["past_due", "unpaid"];

/**
 * PlusSubscription rows that charge the player again: the renewing ones, and
 * those whose last renewal was refused, which go on once the card works.
 */
export const CHARGING_SUBSCRIPTION = {
	...RENEWING_SUBSCRIPTION,
	status: { $in: [RENEWING_SUBSCRIPTION.status, ...FAILED_PAYMENT] },
};

/**
 * A Titan+ card subscription that renews by itself: a second one would be paid
 * next to it every month. One set to end, or past its paid period, does not
 * count, so a player is never locked out of subscribing again.
 */
export async function hasRenewingPlus(userId: Id): Promise<boolean> {
	const found = await PlusSubscriptionModel.exists({
		...RENEWING_SUBSCRIPTION,
		currentPeriodEnd: { $gt: new Date() },
		userId,
	});
	return found !== null;
}

/**
 * PlusSubscription rows a second subscription would be paid next to: not set to
 * end, not past their period, and paid or still tried again.
 */
export const payingSubscription = () => ({
	...CHARGING_SUBSCRIPTION,
	currentPeriodEnd: { $gt: new Date() },
});

/**
 * The card subscription a second one would be paid next to. "payment-failed":
 * the last renewal was refused, and it goes on once the card works again. Null
 * when there is none, by the same rule as `hasRenewingPlus`: one set to end or
 * past its period never stands in the way.
 */
export async function cardSubscription(
	userId: Id
): Promise<"payment-failed" | "renews" | null> {
	const rows = await PlusSubscriptionModel.find(
		{ ...payingSubscription(), userId },
		{ status: 1 }
	).lean<{ status: string }[]>();
	if (rows.length === 0) {
		return null;
	}
	return rows.some((row) => row.status === RENEWING_SUBSCRIPTION.status)
		? "renews"
		: "payment-failed";
}

/** Which of these players have a subscription that matches `rule`. */
async function subscribedUserIds(
	userIds: Id[],
	rule: typeof CHARGING_SUBSCRIPTION | typeof RENEWING_SUBSCRIPTION
): Promise<Set<string>> {
	if (userIds.length === 0) {
		return new Set();
	}
	const ids = await PlusSubscriptionModel.distinct("userId", {
		...rule,
		userId: { $in: userIds },
	});
	return new Set(ids.map(String));
}

/** Players with a live Polar subscription that is not set to cancel. */
const renewingUserIds = (userIds: Id[]) =>
	subscribedUserIds(userIds, RENEWING_SUBSCRIPTION);

/** `hasChargingPlus` for many players at once. */
export const chargingUserIds = (userIds: Id[]) =>
	subscribedUserIds(userIds, CHARGING_SUBSCRIPTION);

/** Whether a card subscription of the player charges again (CHARGING_SUBSCRIPTION). */
export async function hasChargingPlus(userId: Id): Promise<boolean> {
	const found = await PlusSubscriptionModel.exists({
		...CHARGING_SUBSCRIPTION,
		userId,
	});
	return found !== null;
}

/** Titan Plus coupon claims of these players: who claimed, when, how many months. */
export async function plusCouponClaims(userIds: Id[]) {
	const claims = await CouponClaimModel.find(
		{ userId: { $in: userIds } },
		{ claimedAt: 1, couponId: 1, userId: 1 }
	).lean<{ claimedAt?: Date; couponId: ObjectId; userId: ObjectId }[]>();
	if (claims.length === 0) {
		return [];
	}
	const coupons = await CouponModel.find(
		{ _id: { $in: claims.map((c) => c.couponId) }, rewardType: "plus" },
		{ rewardAmount: 1 }
	).lean<{ _id: ObjectId; rewardAmount: number }[]>();
	const months = new Map(coupons.map((c) => [String(c._id), c.rewardAmount]));
	return claims.flatMap((c) => {
		const m = months.get(String(c.couponId));
		return m === undefined
			? []
			: [{ at: c.claimedAt ?? null, months: m, userId: String(c.userId) }];
	});
}

/**
 * Titan+ passes these players used from their inventory (`applyPlusGift` in
 * services/inventory/use.ts): who and when, one month each. The use itself
 * only moves `plusUntil`; the item's history keeps it for good.
 */
export async function plusPassUses(userIds: Id[]) {
	const passes = await StoreItemModel.find(
		{ function: { $regex: "Item_Gift.*Plus" } },
		{ _id: 1 }
	).lean<{ _id: ObjectId }[]>();
	if (passes.length === 0) {
		return [];
	}
	const uses = await ItemHistoryModel.find(
		{
			event: "used",
			fromUserId: { $in: userIds },
			itemId: { $in: passes.map((p) => p._id) },
			via: "applied",
		},
		{ at: 1, fromUserId: 1 }
	).lean<{ at: Date; fromUserId: ObjectId }[]>();
	return uses.map((u) => ({
		at: u.at,
		months: 1,
		userId: String(u.fromUserId),
	}));
}

/** Players with a Titan Plus record of their own (payment, grant, trial, coupon, pass). */
async function usersWithOwnPlus(userIds: Id[]): Promise<Set<string>> {
	if (userIds.length === 0) {
		return new Set();
	}
	const filter = { userId: { $in: userIds } };
	const [donors, claimers, coupons, passes] = await Promise.all([
		DonationModel.distinct("userId", filter),
		PromotionClaimModel.distinct("userId", filter),
		plusCouponClaims(userIds),
		plusPassUses(userIds),
	]);
	return new Set([
		...donors.map(String),
		...claimers.map(String),
		...coupons.map((c) => c.userId),
		...passes.map((p) => p.userId),
	]);
}

interface StaffUser {
	_id: ObjectId;
	steamId?: string;
}

interface Candidate {
	/** What the role gives: its expiry, or the lifetime date. */
	perkUntil: number;
	plusUntil: number;
	userId: string;
}

/** Staff with active Titan Plus and an active staff grant without `r`. */
async function perkCandidates(now: Date, only?: Id[]): Promise<Candidate[]> {
	const staff = await UserModel.find(
		{
			role: staffRoleQuery(),
			...(only ? { _id: { $in: only } } : {}),
		},
		{ steamId: 1 }
	)
		.limit(STAFF_CAP)
		.lean<StaffUser[]>();
	const steamIds = staff.flatMap((u) => (u.steamId ? [u.steamId] : []));
	if (steamIds.length === 0) {
		return [];
	}
	const [grants, profiles] = await Promise.all([
		RoleGrantModel.find(
			{ steamId: { $in: steamIds } },
			{ expiresAt: 1, flags: 1, steamId: 1 }
		).lean<{ expiresAt?: Date | null; flags: string; steamId: string }[]>(),
		ProfileModel.find(
			{ plusUntil: { $gt: now }, userId: { $in: staff.map((u) => u._id) } },
			{ plusUntil: 1, steamId: 1, userId: 1 }
		).lean<{ plusUntil: Date; steamId: string; userId: ObjectId }[]>(),
	]);
	const grantOf = new Map(grants.map((g) => [g.steamId, g]));
	return profiles.flatMap((p) => {
		const grant = grantOf.get(p.steamId);
		const staffGrant =
			grant &&
			isGrantActive(grant, now) &&
			roleFromFlags(grant.flags) !== "user" &&
			!grant.flags.includes("r");
		return staffGrant
			? [
					{
						perkUntil: (grant.expiresAt ?? PLUS_LIFETIME).getTime(),
						plusUntil: p.plusUntil.getTime(),
						userId: String(p.userId),
					},
				]
			: [];
	});
}

/**
 * End of the Titan Plus a staff role gives this player (ms; the lifetime date
 * for a permanent role), or null when no active staff grant gives it.
 */
export async function staffPerkUntil(
	userId: Id,
	now = new Date()
): Promise<number | null> {
	const [candidate] = await perkCandidates(now, [userId]);
	return candidate ? candidate.perkUntil : null;
}

/**
 * User ids whose Titan Plus is only the staff perk (rule at the top of this
 * file). `only` narrows the check to these users (a page of rows); without it
 * the whole team is checked. A few batched queries, none per player.
 */
export async function staffPerkUserIds(
	now = new Date(),
	only?: Id[]
): Promise<Set<string>> {
	if (only && only.length === 0) {
		return new Set();
	}
	const candidates = await perkCandidates(now, only);
	if (candidates.length === 0) {
		return new Set();
	}
	const beyond = candidates.filter((c) => c.plusUntil > c.perkUntil);
	const [renewing, own] = await Promise.all([
		renewingUserIds(candidates.map((c) => c.userId)),
		usersWithOwnPlus(beyond.map((c) => c.userId)),
	]);
	return new Set(
		candidates
			.filter(
				(c) =>
					!renewing.has(c.userId) &&
					(c.plusUntil <= c.perkUntil || !own.has(c.userId))
			)
			.map((c) => c.userId)
	);
}
