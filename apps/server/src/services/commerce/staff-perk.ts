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
//     coupon claim). The second half covers a role whose end date was moved
//     earlier after the perk had been applied.
import { staffRoleQuery } from "@hype/auth";
import {
	CouponClaimModel,
	CouponModel,
	DonationModel,
	PLUS_LIFETIME,
	PlusSubscriptionModel,
	ProfileModel,
	PromotionClaimModel,
	RoleGrantModel,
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

/** Players with a live Polar subscription that is not set to cancel. */
export async function renewingUserIds(userIds: Id[]): Promise<Set<string>> {
	if (userIds.length === 0) {
		return new Set();
	}
	const ids = await PlusSubscriptionModel.distinct("userId", {
		...RENEWING_SUBSCRIPTION,
		userId: { $in: userIds },
	});
	return new Set(ids.map(String));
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

/** Players with a Titan Plus record of their own (payment, grant, trial, coupon). */
async function usersWithOwnPlus(userIds: Id[]): Promise<Set<string>> {
	if (userIds.length === 0) {
		return new Set();
	}
	const filter = { userId: { $in: userIds } };
	const [donors, claimers, coupons] = await Promise.all([
		DonationModel.distinct("userId", filter),
		PromotionClaimModel.distinct("userId", filter),
		plusCouponClaims(userIds),
	]);
	return new Set([
		...donors.map(String),
		...claimers.map(String),
		...coupons.map((c) => c.userId),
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
