// Titan+ loyalty: how many whole months a player has actually spent with
// Titan+, for the crest ladder on the Plus page (web plus-loyalty-model.ts).
//
// The rule, in one place (`loyaltyMonths`):
//
//   months = floor((counted time granted - time taken back - time still to come) / 31 days)
//
// - Counted time granted: every recorded grant of Titan+ with a duration.
//   Payments by card or keys and staff grants (Donation.months, imported rows
//   included), Titan+ coupons and gift cards (CouponClaim of a `plus`
//   coupon), advent doors (AdventClaim parts of kind `plus`), ticket
//   redemptions (RewardTicketEntry `redeem.plus`) and challenge pack bonuses
//   (ChallengeUserState.plusSetIds -> ChallengeSet.plusMonths). A refunded
//   payment has no Donation any more, so it does not count.
// - Not counted: the free trial and other promotions, and a staff role's
//   Titan+ perk. Time like that is treated as used first, so the result never
//   counts more than was really used.
// - Time taken back: a Polar subscription revoked mid-period (the rest of the
//   period is removed from Profile.plusUntil, the Donation stays).
// - Time still to come: Profile.plusUntil - now while it runs. For a staff
//   member only what runs past the role's own perk. Prepaid time counts as
//   it is used.
// - Lifetime Titan+ (not a staff perk): the time since the first dated record
//   of their own, or the granted time if that is more.
//
// Gaps need no special case: new time always starts where the old time ended
// or now, so a lapse adds nothing and takes nothing away.
import {
	AdventClaimModel,
	ChallengeSetModel,
	ChallengeUserStateModel,
	DonationModel,
	mongoose,
	PLUS_LIFETIME,
	PLUS_MONTH_MS,
	PlusSubscriptionModel,
	RewardTicketEntryModel,
} from "@hype/db";

import { plusCouponClaims, staffPerkUntil } from "./staff-perk";
import type { ObjectId } from "./types";

const DAY_MS = 86_400_000;

export interface LoyaltyRecords {
	/** Earliest dated counted grant (ms); null when none is dated. */
	firstAt: number | null;
	/** Counted Titan+ time granted, in ms. */
	grantedMs: number;
	/** End of a staff role's Titan+ perk (ms); null when no staff role gives it. */
	perkUntil: number | null;
	plusUntil: Date | null;
	/** Time taken back from the end after it was granted (revocations), in ms. */
	removedMs: number;
}

/** Whole months with Titan+ (the ladder's unit: one Titan+ month, 31 days). */
export function loyaltyMonths(r: LoyaltyRecords, now = Date.now()): number {
	const until = r.plusUntil?.getTime() ?? null;
	const own = r.grantedMs - r.removedMs;
	let used: number;
	if (r.perkUntil !== null) {
		// The perk covers the time up to its end; only own time past it is prepaid.
		const ahead =
			until === null || r.perkUntil >= PLUS_LIFETIME.getTime()
				? 0
				: Math.max(0, until - Math.max(now, r.perkUntil));
		used = own - ahead;
	} else if (until !== null && until >= PLUS_LIFETIME.getTime()) {
		used = Math.max(own, r.firstAt === null ? 0 : now - r.firstAt);
	} else {
		used = own - (until === null ? 0 : Math.max(0, until - now));
	}
	return used > 0 ? Math.floor(used / PLUS_MONTH_MS) : 0;
}

const earliest = (a: number | null, b: Date | null | undefined) => {
	const t = b ? b.getTime() : null;
	if (t === null || Number.isNaN(t)) {
		return a;
	}
	return a === null ? t : Math.min(a, t);
};

/** One grant of Plus time and when it was given (null when not recorded). */
interface Grant {
	at: Date | null | undefined;
	ms: number;
}

/** Plus time from the challenge packs a player completed (no date is stored). */
async function challengePlusMs(setIds: ObjectId[]): Promise<number> {
	if (!setIds.length) {
		return 0;
	}
	const sets = await ChallengeSetModel.find(
		{ _id: { $in: setIds } },
		{ plusMonths: 1 }
	).lean<{ plusMonths?: number }[]>();
	return sets.reduce(
		(sum, s) => sum + Math.max(0, s.plusMonths ?? 0) * PLUS_MONTH_MS,
		0
	);
}

/** Reads the records `loyaltyMonths` needs for one player (seven small queries). */
export async function loadLoyaltyRecords(
	userId: string | ObjectId,
	plusUntil: Date | null,
	now = new Date()
): Promise<LoyaltyRecords> {
	const uid = new mongoose.Types.ObjectId(String(userId));
	const [donations, coupons, advent, tickets, challengeState, revoked, perk] =
		await Promise.all([
			DonationModel.aggregate<{ first: Date | null; months: number }>([
				{ $match: { months: { $gt: 0 }, userId: uid } },
				{
					$group: {
						_id: null,
						first: { $min: "$date" },
						months: { $sum: "$months" },
					},
				},
			]),
			plusCouponClaims([uid]),
			AdventClaimModel.find(
				{ "paid.kind": "plus", userId: uid },
				{ openedAt: 1, paid: 1 }
			).lean<
				{ openedAt?: Date; paid: { amount?: number; kind: string }[] }[]
			>(),
			RewardTicketEntryModel.find(
				{ reason: "redeem.plus", userId: uid },
				{ createdAt: 1, meta: 1 }
			).lean<{ createdAt?: Date; meta?: { days?: unknown } | null }[]>(),
			ChallengeUserStateModel.findOne({ userId: uid }, { plusSetIds: 1 }).lean<{
				plusSetIds?: ObjectId[];
			}>(),
			PlusSubscriptionModel.find(
				{ revokedAt: { $ne: null }, userId: uid },
				{ currentPeriodEnd: 1, revokedAt: 1 }
			).lean<{ currentPeriodEnd?: Date | null; revokedAt: Date }[]>(),
			staffPerkUntil(uid, now),
		]);

	const [d] = donations;
	const grants: Grant[] = [
		...(d ? [{ at: d.first, ms: d.months * PLUS_MONTH_MS }] : []),
		...coupons.map((c) => ({ at: c.at, ms: c.months * PLUS_MONTH_MS })),
		...advent.flatMap((claim) =>
			claim.paid
				.filter((part) => part.kind === "plus")
				.map((part) => ({
					at: claim.openedAt,
					ms: (part.amount ?? 0) * PLUS_MONTH_MS,
				}))
		),
		...tickets.map((t) => ({
			at: t.createdAt,
			ms: Number(t.meta?.days) * DAY_MS,
		})),
		{ at: null, ms: await challengePlusMs(challengeState?.plusSetIds ?? []) },
	];
	let grantedMs = 0;
	let firstAt: number | null = null;
	for (const g of grants) {
		if (Number.isFinite(g.ms) && g.ms > 0) {
			grantedMs += g.ms;
			firstAt = earliest(firstAt, g.at);
		}
	}
	const removedMs = revoked.reduce(
		(sum, s) =>
			sum +
			(s.currentPeriodEnd
				? Math.max(0, s.currentPeriodEnd.getTime() - s.revokedAt.getTime())
				: 0),
		0
	);
	return { firstAt, grantedMs, perkUntil: perk, plusUntil, removedMs };
}

/** The player's Titan+ loyalty, as sent in the Plus status. */
export async function plusLoyalty(
	userId: string | ObjectId,
	plusUntil: Date | null,
	now = new Date()
): Promise<{ months: number }> {
	const records = await loadLoyaltyRecords(userId, plusUntil, now);
	return { months: loyaltyMonths(records, now.getTime()) };
}
