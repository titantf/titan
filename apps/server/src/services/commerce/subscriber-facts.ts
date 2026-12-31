// What the records say about a player's Titan Plus: since when, how many
// months, and how the most recent time was obtained. Read for a batch of
// players in a few queries (never one per player).
import type { SubscriberSource } from "@hype/contracts/staff-people";
import {
	DonationModel,
	PaymentOrderModel,
	PromotionClaimModel,
} from "@hype/db";

import { sortBy } from "./sort";
import { plusCouponClaims, plusPassUses } from "./staff-perk";
import type { ObjectId } from "./types";

/** Key payments are billed as `tf2keys:<trade offer id>` (services/tradebot/orders.ts). */
const KEY_ORDER_PREFIX = "tf2keys:";

export interface PlusFacts {
	/** Most recent extension: when, and how it was obtained. */
	last: { at: number; source: SubscriberSource } | null;
	/** Months bought or granted in total. */
	months: number;
	/** First payment, grant, coupon, pass or trial (ms); null when undated or unknown. */
	since: number | null;
}

interface PlusRecord {
	/** When the (latest) record of this kind was made; null = undated import. */
	at: number | null;
	/** Earliest record of this kind, when it differs from `at`. */
	first?: number | null;
	months: number;
	source: SubscriberSource;
}

function note(
	facts: Map<string, PlusFacts>,
	userId: string,
	record: PlusRecord
) {
	const f = facts.get(userId) ?? { last: null, months: 0, since: null };
	f.months += record.months;
	const first = record.first ?? record.at;
	if (first !== null) {
		f.since = f.since === null ? first : Math.min(f.since, first);
	}
	// An undated record only decides the source when nothing dated exists.
	const at = record.at ?? 0;
	if (!f.last || at >= f.last.at) {
		f.last = { at, source: record.source };
	}
	facts.set(userId, f);
}

interface DonationFacts {
	_id: ObjectId;
	first: Date | null;
	lastAmount: number | null;
	lastDate: Date | null;
	lastOrder: ObjectId | null;
	months: number;
}

/**
 * Payments and staff grants (Donation): first date, months, and what the
 * latest one was. A donation tied to a `tf2keys:` billing row was paid with
 * keys; any other billing row, or an amount above zero, was paid; a free one
 * was granted by staff.
 */
async function donationFacts(
	userIds: ObjectId[],
	facts: Map<string, PlusFacts>
) {
	const rows = await DonationModel.aggregate<DonationFacts>([
		{ $match: { userId: { $in: userIds } } },
		{ $sort: sortBy(["date", 1], ["_id", 1]) },
		{
			$group: {
				_id: "$userId",
				first: { $min: "$date" },
				lastAmount: { $last: "$amountCents" },
				lastDate: { $last: "$date" },
				lastOrder: { $last: "$paymentOrderId" },
				months: { $sum: "$months" },
			},
		},
	]);
	const orderIds = rows.flatMap((r) => (r.lastOrder ? [r.lastOrder] : []));
	const orders = orderIds.length
		? await PaymentOrderModel.find(
				{ _id: { $in: orderIds } },
				{ polarOrderId: 1 }
			).lean<{ _id: ObjectId; polarOrderId: string }[]>()
		: [];
	const paidWithKeys = new Set(
		orders
			.filter((o) => o.polarOrderId.startsWith(KEY_ORDER_PREFIX))
			.map((o) => String(o._id))
	);
	for (const r of rows) {
		let source: SubscriberSource = "granted";
		if (r.lastOrder && paidWithKeys.has(String(r.lastOrder))) {
			source = "keys";
		} else if (r.lastOrder || (r.lastAmount ?? 0) > 0) {
			source = "paid";
		}
		note(facts, String(r._id), {
			at: r.lastDate?.getTime() ?? null,
			// Null when every payment is undated (old imports).
			first: r.first?.getTime() ?? null,
			// Gifts of days are parts of a month (./subscriber-grant).
			months: Math.floor(r.months),
			source,
		});
	}
}

/**
 * Records behind each player's Titan Plus: payments and staff grants
 * (Donation, plus PaymentOrder for the latest one), free trial and promotions
 * (PromotionClaim), Titan Plus coupons (CouponClaim + Coupon), and Titan+
 * passes used from the inventory (ItemHistory). Players without any record are
 * not in the map.
 */
export async function loadPlusFacts(
	userIds: ObjectId[]
): Promise<Map<string, PlusFacts>> {
	const facts = new Map<string, PlusFacts>();
	if (userIds.length === 0) {
		return facts;
	}
	const [, promotions, coupons, passes] = await Promise.all([
		donationFacts(userIds, facts),
		PromotionClaimModel.find(
			{ userId: { $in: userIds } },
			{ date: 1, userId: 1 }
		).lean<{ date?: Date | null; userId: ObjectId }[]>(),
		plusCouponClaims(userIds),
		plusPassUses(userIds),
	]);
	for (const p of promotions) {
		note(facts, String(p.userId), {
			at: p.date?.getTime() ?? null,
			months: 0,
			source: "trial",
		});
	}
	for (const c of coupons) {
		note(facts, c.userId, {
			at: c.at?.getTime() ?? null,
			months: c.months,
			source: "coupon",
		});
	}
	for (const p of passes) {
		note(facts, p.userId, {
			at: p.at.getTime(),
			months: p.months,
			source: "pass",
		});
	}
	return facts;
}
