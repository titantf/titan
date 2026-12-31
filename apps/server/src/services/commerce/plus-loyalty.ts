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
//   coupon), Titan+ passes used from the inventory (ItemHistory), advent
//   doors (AdventClaim parts of kind `plus`), ticket redemptions (ledger
//   entries `redeem.plus`) and challenge pack bonuses
//   (ChallengeUserState.plusSetIds -> ChallengeSet.plusMonths). A refunded
//   payment has no Donation any more, so it does not count.
// - Not counted: the free trial and other promotions, and a staff role's
//   Titan+ perk. Time like that is treated as used first, so the result never
//   counts more than was really used.
// - Time taken back: a Polar subscription revoked mid-period (the rest of the
//   period is removed from Profile.plusUntil, the Donation stays), and Titan+
//   that staff ended early (`Profile.plusEnds`, ./plus-ends).
// - Time still to come: Profile.plusUntil - now while it runs. For a staff
//   member only what runs past the role's own perk. Prepaid time counts as
//   it is used.
// - Lifetime Titan+ (not a staff perk): the time since the first dated record
//   of their own, or the granted time if that is more. An undated imported
//   payment was made before 22 Jan 2019, when the old site began storing
//   dates. With no dated record at all, from the day their Titan+ role was
//   given on this site, or from 22 Jan 2019 for a role imported from the old
//   site (#879). Titan+ for life from staff (#1702) has a Donation without a
//   length: it counts from that day. When staff end a lifetime membership,
//   the time used under it is stored in the same place and stays counted.
//
// Gaps need no special case: new time always starts where the old time ended
// or now, so a lapse adds nothing and takes nothing away.
import {
	AdventClaimModel,
	ChallengeSetModel,
	ChallengeUserStateModel,
	DonationModel,
	LedgerEntryModel,
	mongoose,
	PLUS_LIFETIME,
	PLUS_MONTH_MS,
	PlusSubscriptionModel,
	RoleGrantModel,
} from "@hype/db";

import { plusEndsOf } from "./plus-ends";
import { plusCouponClaims, plusPassUses, staffPerkUntil } from "./staff-perk";
import type { ObjectId } from "./types";

const DAY_MS = 86_400_000;

/** First payment date the old site stored; undated imported rows are older. */
export const LEGACY_UNDATED_BEFORE = new Date("2019-01-22T00:00:00.000Z");

export interface LoyaltyRecords {
	/** Time used under lifetime memberships that staff ended, in ms. */
	endedLifetimeMs?: number;
	/** Earliest dated counted grant (ms); null when none is dated. */
	firstAt: number | null;
	/** Counted Titan+ time granted, in ms. */
	grantedMs: number;
	/** Start of a lifetime member with no dated record (ms), else null. */
	lifetimeStartAt?: number | null;
	/** End of a staff role's Titan+ perk (ms); null when no staff role gives it. */
	perkUntil: number | null;
	plusUntil: Date | null;
	/** Time taken back from the end after it was granted (revocations, ends by staff), in ms. */
	removedMs: number;
}

/** Whole months with Titan+ (the ladder's unit: one Titan+ month, 31 days). */
export function loyaltyMonths(r: LoyaltyRecords, now = Date.now()): number {
	const until = r.plusUntil?.getTime() ?? null;
	const own = r.grantedMs - r.removedMs + (r.endedLifetimeMs ?? 0);
	let used: number;
	if (r.perkUntil !== null) {
		// The perk covers the time up to its end; only own time past it is prepaid.
		const ahead =
			until === null || r.perkUntil >= PLUS_LIFETIME.getTime()
				? 0
				: Math.max(0, until - Math.max(now, r.perkUntil));
		used = own - ahead;
	} else if (until !== null && until >= PLUS_LIFETIME.getTime()) {
		const start = r.firstAt ?? r.lifetimeStartAt ?? null;
		used = Math.max(own, start === null ? 0 : now - start);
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

/** A Donation row with no date (an old-site payment from before 2019). */
const UNDATED = { $eq: [{ $ifNull: ["$date", null] }, null] };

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

/** When staff last gave this player Titan+ for life (ms); null when never. */
export async function lifetimeGiftAt(userId: ObjectId): Promise<number | null> {
	const gift = await DonationModel.findOne(
		{ grantedById: { $exists: true }, months: 0, userId },
		{ date: 1 }
	)
		.sort({ date: -1 })
		.lean<{ date?: Date | null }>();
	return gift?.date?.getTime() ?? null;
}

/**
 * Start of a lifetime member with no dated record: when their Titan+ role
 * was given on this site, or LEGACY_UNDATED_BEFORE for an imported role (the
 * old site stored no date for it).
 */
export async function lifetimeStart(userId: ObjectId): Promise<number> {
	const giftAt = await lifetimeGiftAt(userId);
	if (giftAt !== null) {
		return giftAt;
	}
	const grant = await RoleGrantModel.findOne(
		{ userId },
		{ createdAt: 1, legacyId: 1 }
	).lean<{ createdAt?: Date; legacyId?: unknown }>();
	const at =
		grant && (grant.legacyId ?? null) === null ? grant.createdAt : null;
	return at ? at.getTime() : LEGACY_UNDATED_BEFORE.getTime();
}

/** Reads the records `loyaltyMonths` needs for one player (a dozen small queries at most). */
export async function loadLoyaltyRecords(
	userId: string | ObjectId,
	plusUntil: Date | null,
	now = new Date()
): Promise<LoyaltyRecords> {
	const uid = new mongoose.Types.ObjectId(String(userId));
	const [
		donations,
		coupons,
		passes,
		advent,
		tickets,
		challengeState,
		revoked,
		perk,
		ends,
	] = await Promise.all([
		DonationModel.aggregate<{
			first: Date | null;
			months: number;
			undated: number;
		}>([
			{ $match: { months: { $gt: 0 }, userId: uid } },
			{
				$group: {
					_id: null,
					first: { $min: "$date" },
					months: { $sum: "$months" },
					undated: { $sum: { $cond: [UNDATED, 1, 0] } },
				},
			},
		]),
		plusCouponClaims([uid]),
		plusPassUses([uid]),
		AdventClaimModel.find(
			{ "paid.kind": "plus", userId: uid },
			{ openedAt: 1, paid: 1 }
		).lean<{ openedAt?: Date; paid: { amount?: number; kind: string }[] }[]>(),
		LedgerEntryModel.find(
			{ currency: "tickets", reason: "redeem.plus", userId: uid },
			{ createdAt: 1, meta: 1 }
		).lean<{ createdAt?: Date; meta?: { days?: unknown } | null }[]>(),
		ChallengeUserStateModel.findOne({ userId: uid }, { plusSetIds: 1 }).lean<{
			plusSetIds?: ObjectId[];
		}>(),
		PlusSubscriptionModel.find(
			{ revokedAt: { $ne: null }, userId: uid },
			{ currentPeriodEnd: 1, revokedAt: 1, takenMs: 1 }
		).lean<
			{
				currentPeriodEnd?: Date | null;
				revokedAt: Date;
				takenMs?: number;
			}[]
		>(),
		staffPerkUntil(uid, now),
		plusEndsOf(uid),
	]);

	const [d] = donations;
	const grants: Grant[] = [
		...(d ? [{ at: d.first, ms: d.months * PLUS_MONTH_MS }] : []),
		...[...coupons, ...passes].map((c) => ({
			at: c.at,
			ms: c.months * PLUS_MONTH_MS,
		})),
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
	if (d?.undated) {
		firstAt = earliest(firstAt, LEGACY_UNDATED_BEFORE);
	}
	const revokedMs = revoked.reduce(
		(sum, s) =>
			sum +
			// Rows from before the taken time was stored: the rest of the period.
			(s.takenMs ??
				(s.currentPeriodEnd
					? Math.max(0, s.currentPeriodEnd.getTime() - s.revokedAt.getTime())
					: 0)),
		0
	);
	const takenMs = ends.reduce((sum, end) => sum + end.takenMs, 0);
	const endedLifetimeMs = ends.reduce((sum, end) => sum + end.lifetimeMs, 0);
	// A lifetime check, not an active one: plusUntil at or past PLUS_LIFETIME.
	const untilMs = plusUntil?.getTime() ?? null;
	const lifetime = untilMs !== null && untilMs >= PLUS_LIFETIME.getTime();
	let lifetimeStartAt: number | null = null;
	if (lifetime && perk === null && firstAt === null) {
		const start = await lifetimeStart(uid);
		// Lifetime for a second time: what was used before it comes on top.
		const usedBefore = ends
			.filter((end) => end.at.getTime() <= start)
			.reduce((sum, end) => sum + end.lifetimeMs, 0);
		lifetimeStartAt = start - usedBefore;
	}
	return {
		endedLifetimeMs,
		firstAt,
		grantedMs,
		lifetimeStartAt,
		perkUntil: perk,
		plusUntil,
		removedMs: revokedMs + takenMs,
	};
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
