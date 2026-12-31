// Staff grants of gems and credits (edit.php): a delivered order, the credit,
// the player's notification and the staff log entry, in one transaction.
import { ExchangeOrderModel, ProfileModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { credit } from "@hype/db/lib/wallet";

import { logStaffAction, type StaffActor } from "../admin/logs";
import { CommerceError } from "./errors";
import {
	assertAmount,
	type ExchangeOrderLean,
	orderOnce,
	serializeOrder,
} from "./exchange";
import { type CommerceProfile, notify } from "./users";

/**
 * Replay of a staff grant: the stored order and the target's current balance
 * (the grant's request id is the staff request's Idempotency-Key, unique per
 * target user on ExchangeOrder — a second guard behind `idempotent()`).
 */
async function grantReplay(
	order: ExchangeOrderLean,
	currency: "credits" | "gems"
) {
	const profile = await ProfileModel.findOne(
		{ userId: order.userId },
		currency
	).lean<Record<string, number>>();
	return { balance: profile?.[currency] ?? 0, order: serializeOrder(order) };
}

/**
 * "Add Gems" / "Giveaway Gems": delivered Buy Gems order + credit +
 * notification + staff log entry, in one transaction.
 */
export async function adminAddGems(
	target: CommerceProfile,
	gems: number,
	giveaway: boolean,
	admin: StaffActor,
	requestId?: string
) {
	assertAmount(gems);
	const run = () => grantGems(target, gems, giveaway, admin, requestId);
	if (!requestId) {
		return await run();
	}
	return await orderOnce(
		target.userId,
		{
			key: requestId,
			matches: (o) =>
				o.type === "Buy Gems" &&
				o.amount === gems &&
				o.note === (giveaway ? "giveaway" : ""),
		},
		run,
		(o) => grantReplay(o, "gems")
	);
}

async function grantGems(
	target: CommerceProfile,
	gems: number,
	giveaway: boolean,
	admin: StaffActor,
	requestId: string | undefined
) {
	const adminId = admin.id;
	return await withTransaction(async (session) => {
		const [order] = await ExchangeOrderModel.create(
			[
				{
					amount: gems,
					handledAt: new Date(),
					handledById: adminId,
					...(requestId ? { idempotencyKey: requestId } : {}),
					note: giveaway ? "giveaway" : "",
					status: "delivered",
					steamId: target.steamId,
					type: "Buy Gems",
					userId: target.userId,
				},
			],
			{ session }
		);
		const balance = await credit(target.userId, "gems", gems, {
			meta: { by: String(adminId) },
			reason: giveaway ? "promotion.gems" : "exchange.staff-gems",
			ref: { id: order?._id, type: "ExchangeOrder" },
			session,
		});
		await logStaffAction(
			admin,
			`${giveaway ? "gave away" : "added"} ${gems} gems to "${target.steamId}" (order ${String(order?._id)})`,
			{ session }
		);
		await notify(
			giveaway
				? {
						message: `Congratulations! You have received ${gems.toLocaleString("en-US")} gems from a promotion.`,
						payload: { href: "/bank/history" },
						recipientId: target.userId,
						title: "Promotion Reward",
						type: "exchange.promotion",
					}
				: {
						message: `Your gems exchange order has been delivered: ${gems.toLocaleString("en-US")} gems were added to your account.`,
						recipientId: target.userId,
						title: "Order Delivered",
						type: "exchange.delivered",
					},
			session
		);
		return { balance, order: order ? serializeOrder(order.toObject()) : null };
	});
}

/** "Add Credits": delivered Buy Credits order (amount in cents) + credit + staff log entry. */
export async function adminAddCredits(
	target: CommerceProfile,
	cents: number,
	admin: StaffActor,
	requestId?: string
) {
	if (!Number.isSafeInteger(cents) || cents <= 0) {
		throw new CommerceError(400, "INVALID_AMOUNT", "Invalid amount");
	}
	const run = () => grantCredits(target, cents, admin, requestId);
	if (!requestId) {
		return await run();
	}
	return await orderOnce(
		target.userId,
		{
			key: requestId,
			matches: (o) => o.type === "Buy Credits" && o.amount === cents,
		},
		run,
		(o) => grantReplay(o, "credits")
	);
}

async function grantCredits(
	target: CommerceProfile,
	cents: number,
	admin: StaffActor,
	requestId: string | undefined
) {
	const adminId = admin.id;
	return await withTransaction(async (session) => {
		const [order] = await ExchangeOrderModel.create(
			[
				{
					amount: cents,
					handledAt: new Date(),
					handledById: adminId,
					...(requestId ? { idempotencyKey: requestId } : {}),
					status: "delivered",
					steamId: target.steamId,
					type: "Buy Credits",
					userId: target.userId,
				},
			],
			{ session }
		);
		const balance = await credit(target.userId, "credits", cents, {
			meta: { by: String(adminId) },
			reason: "exchange.staff-credits",
			ref: { id: order?._id, type: "ExchangeOrder" },
			session,
		});
		await logStaffAction(
			admin,
			`added $${(cents / 100).toFixed(2)} credits to "${target.steamId}" (order ${String(order?._id)})`,
			{ session }
		);
		await notify(
			{
				message: `Your order has been delivered: $${(cents / 100).toFixed(2)} credits were added to your account.`,
				recipientId: target.userId,
				title: "Order Delivered",
				type: "exchange.delivered",
			},
			session
		);
		return { balance, order: order ? serializeOrder(order.toObject()) : null };
	});
}
