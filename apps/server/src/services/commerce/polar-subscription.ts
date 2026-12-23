// Polar subscription webhooks → PlusSubscription state (called from ./polar
// once the event is known to be a Titan+ subscription of a known user).
//
// Polar can deliver subscription events late, twice or out of order, so the
// row only moves forward:
//   - a revocation is final: later active / canceled events change nothing;
//   - an event about an older version of the subscription (Polar's
//     `modifiedAt`, falling back to `createdAt`) than the one stored is
//     ignored, so a late "active" cannot undo a newer cancellation.
// A revocation takes back the unused part of the period exactly once, and only
// time a payment of that period gave: after a failed renewal Polar has already
// moved the period on, but nobody paid for it, so nothing is taken (bonus
// months, keys and coupons stay). The time taken is written on the payment, so
// a refund of the same payment takes only the rest (./polar-refund). The
// read and the write share one transaction: two events for one subscription
// conflict on the row and the loser retries against the winner's state.
import type {
	PolarSubscription,
	SubscriptionEvent,
} from "@hype/auth/lib/polar-hooks";
import { PaymentOrderModel, PlusSubscriptionModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logEvent } from "../../lib/request-log";
import { isDuplicateKey } from "./errors";
import { shortenPlus } from "./plus";
import type { ClientSession, ObjectId } from "./types";

/** How far our clock may run behind Polar's when a payment opens a period. */
const CLOCK_SLACK_MS = 60_000;

interface StoredSubscription {
	polarModifiedAt?: Date | null;
	revokedAt?: Date | null;
}

/** When Polar last changed `sub`, by Polar's clock; null when unknown. */
export function polarModifiedAtOf(sub: PolarSubscription): Date | null {
	const raw = sub.modifiedAt ?? sub.createdAt;
	if (!raw) {
		return null;
	}
	const at = new Date(raw);
	return Number.isNaN(at.getTime()) ? null : at;
}

/** Why `event` must not change `row`, or null when it applies. */
function ignoredBecause(
	row: StoredSubscription | null,
	event: SubscriptionEvent,
	at: Date | null
): string | null {
	if (row?.revokedAt) {
		return event === "revoked" ? "already revoked" : "revoked is final";
	}
	if (
		event !== "revoked" &&
		at &&
		row?.polarModifiedAt &&
		at.getTime() < row.polarModifiedAt.getTime()
	) {
		return "older than the stored state";
	}
	return null;
}

/**
 * Take back what is left of the paid period (never more than the payment
 * gave) and note it on the payment. Returns the ms taken; 0 when no payment
 * covers the period.
 */
async function takeBackUnused(
	sub: PolarSubscription,
	userId: string,
	session: ClientSession
): Promise<number> {
	const remaining = sub.currentPeriodEnd.getTime() - Date.now();
	if (remaining <= 0) {
		return 0;
	}
	const payment = await PaymentOrderModel.findOne(
		{
			createdAt: {
				$gte: new Date(sub.currentPeriodStart.getTime() - CLOCK_SLACK_MS),
			},
			polarSubscriptionId: sub.id,
			status: { $in: ["fulfilled", "partially_refunded"] },
		},
		{ "fulfilment.grantedMs": 1 },
		{ session }
	)
		.sort({ createdAt: -1 })
		.lean<{ _id: ObjectId; fulfilment?: { grantedMs?: number } }>();
	const granted = payment?.fulfilment?.grantedMs ?? 0;
	if (!payment || granted <= 0) {
		return 0;
	}
	const taken = await shortenPlus(
		userId,
		Math.min(remaining, granted),
		session
	);
	await PaymentOrderModel.updateOne(
		{ _id: payment._id },
		{ $set: { "fulfilment.revokedMs": taken } },
		{ session }
	);
	return taken;
}

/**
 * Apply one subscription event for `userId` (see the file comment). A new
 * subscription sends several events at once: the ones that lose the race to
 * insert the row run again on the winner's.
 */
export async function applySubscriptionEvent(
	sub: PolarSubscription,
	event: SubscriptionEvent,
	userId: string
): Promise<void> {
	try {
		await applyOnce(sub, event, userId);
	} catch (error) {
		if (!isDuplicateKey(error)) {
			throw error;
		}
		await applyOnce(sub, event, userId);
	}
}

async function applyOnce(
	sub: PolarSubscription,
	event: SubscriptionEvent,
	userId: string
): Promise<void> {
	const at = polarModifiedAtOf(sub);
	await withTransaction(async (session) => {
		const row = await PlusSubscriptionModel.findOne(
			{ polarSubscriptionId: sub.id },
			{ polarModifiedAt: 1, revokedAt: 1 },
			{ session }
		).lean<StoredSubscription>();
		const ignored = ignoredBecause(row, event, at);
		if (ignored) {
			logEvent("info", {
				action: "polar.subscription_event_ignored",
				polar: { event, id: sub.id },
				reason: ignored,
			});
			return;
		}
		await PlusSubscriptionModel.updateOne(
			{ polarSubscriptionId: sub.id },
			{
				$set: {
					cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
					currentPeriodEnd: sub.currentPeriodEnd,
					status: event === "revoked" ? "revoked" : sub.status,
					userId,
					...(at ? { polarModifiedAt: at } : {}),
					...(event === "revoked" ? { revokedAt: new Date() } : {}),
				},
			},
			{ session, upsert: true }
		);
		// Revocation ends access now: take back the unused part of the period.
		// `row.revokedAt` was unset (checked above), so this runs once.
		if (event === "revoked") {
			const takenMs = await takeBackUnused(sub, userId, session);
			await PlusSubscriptionModel.updateOne(
				{ polarSubscriptionId: sub.id },
				{ $set: { takenMs } },
				{ session }
			);
		}
	});
}
