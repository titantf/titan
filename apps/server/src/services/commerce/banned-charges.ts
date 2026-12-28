// Banned-charge backstop on the Polar webhook path.
//
// A ban asks for the player's subscriptions to end (./renewal-stops), but
// that runs later and needs Polar to answer. If Polar charges a banned
// player anyway (a renewal that went through first, an order nobody
// stopped), or tells us that a banned player's Titan+ subscription is active
// and set to renew, this records it once in BannedCharge, logs a warning and
// tells every admin: refund the order, cancel the subscription. It runs after
// the normal fulfilment and never calls Polar; staff act in Polar themselves.
// A failure here fails the webhook, so Polar redelivers and the (idempotent)
// fulfilment and this check run again.
import { ADMIN_ROLE_PATTERN } from "@hype/auth";
import type {
	PolarFulfilment,
	PolarOrder,
	PolarSubscription,
} from "@hype/auth/lib/polar-hooks";
import { BannedChargeModel, UserModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { logEvent } from "../../lib/request-log";
import { type PolarProductIds, slugFor, userIdOf } from "./polar";
import type { ClientSession, ObjectId } from "./types";
import { notify } from "./users";

export type BannedChargeAction = "refund" | "cancel";

export interface BannedChargeInput {
	actions: BannedChargeAction[];
	amountCents: number;
	billingReason: string;
	currency: string;
	/** One row per webhook fact (redeliveries write nothing new). */
	key: string;
	polarOrderId?: string;
	polarSubscriptionId?: string;
	source: "order.paid" | "subscription";
	userId: string;
}

interface BanMirror {
	banExpires?: Date | null;
	banned?: boolean | null;
}

/**
 * The ban in force on the user at `now`, as mirrored on User: `undefined`
 * when there is none, otherwise when it ends (null when permanent).
 */
export async function banInForce(
	userId: string,
	now: Date
): Promise<Date | null | undefined> {
	const user = await UserModel.findById(userId, {
		banExpires: 1,
		banned: 1,
	}).lean<BanMirror>();
	if (!user?.banned) {
		return;
	}
	const ends = user.banExpires ?? null;
	if (ends && ends.getTime() <= now.getTime()) {
		return;
	}
	return ends;
}

const money = (cents: number, currency: string) =>
	`${(cents / 100).toFixed(2)} ${currency.toUpperCase()}`.trim();

function staffMessage(input: BannedChargeInput): string {
	const todo = input.actions
		.map((a) =>
			a === "refund"
				? `refund order ${input.polarOrderId} (${money(input.amountCents, input.currency)})`
				: `cancel subscription ${input.polarSubscriptionId}`
		)
		.join(" and ");
	return `Polar charged or renewed a banned player. In Polar: ${todo}.`;
}

/** Tell every admin/root (in the row's transaction, so exactly once). */
async function notifyStaff(
	input: BannedChargeInput,
	rowId: ObjectId,
	session: ClientSession
): Promise<number> {
	const staff = await UserModel.find(
		{ role: { $regex: ADMIN_ROLE_PATTERN } },
		{ _id: 1 },
		{ session }
	)
		.limit(50)
		.lean<{ _id: ObjectId }[]>();
	for (const s of staff) {
		// biome-ignore lint/performance/noAwaitInLoops: writes share one transaction session
		await notify(
			{
				message: staffMessage(input),
				payload: {
					actions: input.actions,
					bannedChargeId: String(rowId),
					href: `/admin/users/${input.userId}/economy`,
					polarOrderId: input.polarOrderId ?? null,
					polarSubscriptionId: input.polarSubscriptionId ?? null,
					userId: input.userId,
				},
				recipientId: s._id,
				title: "Banned player was charged",
				type: "commerce.banned-charge",
			},
			session
		);
	}
	return staff.length;
}

/**
 * Record the charge once per key and alert staff. Returns whether this call
 * recorded it (false for a redelivery or a player who is not banned).
 */
export async function flagBannedCharge(
	input: BannedChargeInput,
	now = new Date()
): Promise<boolean> {
	const banEndsAt = await banInForce(input.userId, now);
	if (banEndsAt === undefined) {
		return false;
	}
	let alerted = 0;
	const created = await withTransaction(async (session) => {
		const res = await BannedChargeModel.updateOne(
			{ key: input.key },
			{ $setOnInsert: { ...input, banEndsAt, status: "open" } },
			{ session, upsert: true }
		);
		const rowId = res.upsertedId as ObjectId | null;
		if (!rowId) {
			return false;
		}
		alerted = await notifyStaff(input, rowId, session);
		return true;
	}).catch((error: unknown) => {
		// A redelivery wrote the same row at the same moment.
		if (isDuplicateKeyError(error)) {
			return false;
		}
		throw error;
	});
	if (created) {
		logEvent("warn", {
			action: "polar.banned_charge",
			polar: {
				actions: input.actions,
				key: input.key,
				orderId: input.polarOrderId ?? null,
				subscriptionId: input.polarSubscriptionId ?? null,
			},
			staffNotified: alerted,
			userId: input.userId,
		});
	}
	return created;
}

/** order.paid: any paid order of a banned player is refunded; a renewal is also cancelled. */
export function checkOrder(order: PolarOrder, now = new Date()) {
	const userId = userIdOf(order);
	if (!userId || order.totalAmount <= 0) {
		return Promise.resolve(false);
	}
	const subscriptionId = order.subscriptionId ?? undefined;
	return flagBannedCharge(
		{
			actions: subscriptionId ? ["refund", "cancel"] : ["refund"],
			amountCents: order.totalAmount,
			billingReason: order.billingReason ?? "",
			currency: order.currency ?? "",
			key: `order:${order.id}`,
			polarOrderId: order.id,
			...(subscriptionId ? { polarSubscriptionId: subscriptionId } : {}),
			source: "order.paid",
			userId,
		},
		now
	);
}

/** subscription.active: a banned player's Titan+ that is still set to renew is cancelled. */
export function checkSubscription(
	sub: PolarSubscription,
	ids: PolarProductIds,
	now = new Date()
) {
	const userId = userIdOf(sub);
	if (
		!userId ||
		sub.cancelAtPeriodEnd ||
		slugFor(sub.productId, ids) !== "titan-plus"
	) {
		return Promise.resolve(false);
	}
	const periodEnd = sub.currentPeriodEnd
		? new Date(sub.currentPeriodEnd).toISOString()
		: "none";
	return flagBannedCharge(
		{
			actions: ["cancel"],
			amountCents: 0,
			billingReason: "",
			currency: "",
			key: `subscription:${sub.id}:${periodEnd}`,
			polarSubscriptionId: sub.id,
			source: "subscription",
			userId,
		},
		now
	);
}

/**
 * The fulfilment with the backstop after it: the normal handling runs first
 * (and stays exactly-once), then the charge or renewal is checked.
 */
export function withBannedChargeBackstop(
	inner: PolarFulfilment,
	ids: PolarProductIds
): PolarFulfilment {
	return {
		...inner,
		orderPaid: async (order) => {
			await inner.orderPaid(order);
			await checkOrder(order);
		},
		subscriptionChanged: async (sub, event) => {
			await inner.subscriptionChanged(sub, event);
			if (event === "active") {
				await checkSubscription(sub, ids);
			}
		},
	};
}

/** Charges still waiting for staff (for the job's alert). */
export function openBannedCharges(limit = 10) {
	return BannedChargeModel.find(
		{ status: "open" },
		{ actions: 1, key: 1, polarOrderId: 1, polarSubscriptionId: 1, userId: 1 }
	)
		.sort({ createdAt: 1 })
		.limit(limit)
		.lean();
}

export const countOpenBannedCharges = () =>
	BannedChargeModel.countDocuments({ status: "open" });
