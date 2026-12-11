// Exchange staff tools: delivery queue (orders.php / update_order.php /
// external/admin/_order_update.php), stock and edit.php gem/credit grants.
import type {
	ExchangeOrderStatus,
	ExchangeOrderType,
	StockType,
} from "@hype/db";
import { ExchangeOrderModel, ProfileModel, StockModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { credit } from "@hype/db/lib/wallet";
import type { StaffActor } from "../admin/logs";
import { logStaffAction } from "../admin/logs";
import { SCRAP_PER_REFINED, WITHDRAW_GEMS_PER_REFINED } from "./constants";
import { CommerceError } from "./errors";
import type { ExchangeOrderLean } from "./exchange";
import { assertAmount, getStock, orderOnce, serializeOrder } from "./exchange";
import { sortBy } from "./sort";
import type { ClientSession, ObjectId } from "./types";
import type { CommerceProfile } from "./users";
import { getProfileByUserId, notify } from "./users";

type Id = string | ObjectId;

export async function setStock(
	type: StockType,
	patch: { priceCents?: number; quantity?: number },
	actor?: StaffActor
) {
	await withTransaction(async (session) => {
		const before = await StockModel.findOneAndUpdate(
			{ type },
			{ $set: patch, $setOnInsert: { type } },
			{ session, upsert: true }
		).lean<{ priceCents?: number; quantity?: number } | null>();
		if (actor) {
			const changes = (["priceCents", "quantity"] as const)
				.filter((k) => patch[k] !== undefined)
				.map((k) => `${k} ${before?.[k] ?? "unset"} → ${patch[k]}`);
			await logStaffAction(
				actor,
				`set ${type} stock: ${changes.join(", ") || "no change"}`,
				{ session }
			);
		}
	});
	return getStock();
}

/* --------------------------------- admin ---------------------------------- */

export const QUEUE_TYPES: ExchangeOrderType[] = [
	"Withdraw Gems",
	"Buy Keys",
	"Buy Refined",
];

/**
 * orders.php default view: pending/failed delivery orders grouped per user
 * (SUM(amount)), pending first then largest amount.
 */
export async function adminQueue() {
	const rows = await ExchangeOrderModel.aggregate<{
		_id: { type: ExchangeOrderType; userId: ObjectId };
		amount: number;
		count: number;
		date: Date;
		status: ExchangeOrderStatus;
	}>([
		{
			$match: {
				status: { $in: ["pending", "failed"] },
				type: { $in: QUEUE_TYPES },
			},
		},
		{
			$group: {
				_id: { type: "$type", userId: "$userId" },
				amount: { $sum: "$amount" },
				count: { $sum: 1 },
				date: { $min: "$date" },
				// "failed" > "pending" alphabetically → $min gives pending when any is pending.
				status: { $min: "$status" },
			},
		},
		{ $sort: sortBy(["amount", -1], ["status", -1]) },
		{ $limit: 500 },
	]);
	const profiles = await ProfileModel.find(
		{ userId: { $in: rows.map((r) => r._id.userId) } },
		"userId steamId name avatar tradeUrl gems"
	).lean<CommerceProfile[]>();
	const byUser = new Map(profiles.map((p) => [String(p.userId), p]));
	return rows
		.map((r) => {
			const p = byUser.get(String(r._id.userId));
			return {
				amount: r.amount,
				count: r.count,
				date: r.date.toISOString(),
				status: r.status,
				type: r._id.type,
				user: {
					avatar: p?.avatar ?? "",
					gems: p?.gems ?? 0,
					id: String(r._id.userId),
					name: p?.name ?? "Unknown",
					steamId: p?.steamId ?? "",
					tradeUrl: p?.tradeUrl ?? "",
				},
			};
		})
		.sort((a, b) => {
			if (a.status === b.status) {
				return b.amount - a.amount;
			}
			return a.status === "pending" ? -1 : 1;
		});
}

/** orders.php per-user view: all delivery orders of one user + their gems balance. */
export async function adminUserOrders(userId: Id) {
	const profile = await getProfileByUserId(userId);
	const orders = await ExchangeOrderModel.find({ userId })
		.sort(sortBy(["date", -1], ["_id", -1]))
		.limit(500)
		.lean<ExchangeOrderLean[]>();
	return {
		orders: orders.map(serializeOrder),
		user: {
			avatar: profile.avatar ?? "",
			gems: profile.gems ?? 0,
			id: String(profile.userId),
			name: profile.name ?? "",
			steamId: profile.steamId,
			tradeUrl: profile.tradeUrl ?? "",
		},
	};
}

export type AdminOrderAction = "deliver" | "fail" | "refund";

const ACTION_FROM: Record<AdminOrderAction, ExchangeOrderStatus[]> = {
	deliver: ["pending", "failed"],
	fail: ["pending"],
	refund: ["pending", "failed"],
};
const ACTION_TO: Record<AdminOrderAction, ExchangeOrderStatus> = {
	deliver: "delivered",
	fail: "failed",
	refund: "refunded",
};

/**
 * update_order.php / _order_update.php — applies to all of a user's queued
 * delivery orders (legacy behaviour) or to a single order.
 * deliver: → delivered, "Order Delivered" notification.
 * fail: pending → failed, "Order Failed" notification (no refund).
 * refund: → refunded, gems returned (1,000 gems per refined) + stock released.
 */
export interface OrderTarget {
	orderId?: string;
	/** Only this queue type (the queue row's type); omit for every type. */
	type?: ExchangeOrderType;
	userId?: string;
}

export function processOrders(
	action: AdminOrderAction,
	target: OrderTarget,
	actor: StaffActor
) {
	return withTransaction(async (session) => {
		const done = await transitionOrders(action, target, actor.id, session);
		const byUser = new Map<string, ExchangeOrderLean[]>();
		for (const o of done) {
			const list = byUser.get(String(o.userId)) ?? [];
			list.push(o);
			byUser.set(String(o.userId), list);
		}
		for (const [uid, orders] of byUser) {
			// biome-ignore lint/performance/noAwaitInLoops: writes share one transaction session (no parallel ops on a session)
			await settleUser(action, uid, orders, session);
		}
		const refundedGems =
			action === "refund" ? done.reduce((n, o) => n + refundGemsOf(o), 0) : 0;
		await logStaffAction(
			actor,
			`${ACTION_TO[action]} ${done.length} exchange order(s) of ${[...byUser.keys()].map((u) => `"${u}"`).join(", ")}: ${done.map((o) => `${String(o._id)} (${o.type}, ${o.amount})`).join(", ")}${action === "refund" ? `; refunded ${refundedGems} gems` : ""}`,
			{ session }
		);
		return {
			orderIds: done.map((o) => String(o._id)),
			refundedGems,
			updated: done.length,
		};
	});
}

/** Count and gem refund of what an action would touch (confirm dialog). */
export async function previewOrders(
	action: AdminOrderAction,
	target: OrderTarget
) {
	const orders = await ExchangeOrderModel.find(orderFilter(action, target))
		.limit(500)
		.lean<ExchangeOrderLean[]>();
	return {
		count: orders.length,
		refundGems:
			action === "refund" ? orders.reduce((n, o) => n + refundGemsOf(o), 0) : 0,
		types: [...new Set(orders.map((o) => o.type))],
	};
}

function orderFilter(
	action: AdminOrderAction,
	target: OrderTarget
): Record<string, unknown> {
	const filter: Record<string, unknown> = {
		status: { $in: ACTION_FROM[action] },
		type: { $in: QUEUE_TYPES },
	};
	if (target.orderId) {
		filter._id = target.orderId;
	} else if (target.userId) {
		filter.userId = target.userId;
		if (target.type) {
			filter.type = target.type;
		}
	} else {
		throw new CommerceError(400, "BAD_REQUEST", "orderId or userId required");
	}
	return filter;
}

/** Conditionally move each matching order to the action's target status. */
async function transitionOrders(
	action: AdminOrderAction,
	target: OrderTarget,
	adminId: Id,
	session: ClientSession
): Promise<ExchangeOrderLean[]> {
	const filter = orderFilter(action, target);
	const candidates = await ExchangeOrderModel.find(filter, null, {
		session,
	}).lean<ExchangeOrderLean[]>();
	const done: ExchangeOrderLean[] = [];
	for (const o of candidates) {
		// biome-ignore lint/performance/noAwaitInLoops: conditional per-order transition inside one transaction
		const updated = await ExchangeOrderModel.findOneAndUpdate(
			{ _id: o._id, status: { $in: ACTION_FROM[action] } },
			{
				$set: {
					handledAt: new Date(),
					handledById: adminId,
					status: ACTION_TO[action],
				},
			},
			{ session }
		).lean<ExchangeOrderLean>();
		if (updated) {
			done.push(updated);
		}
	}
	if (!done.length) {
		throw new CommerceError(404, "NO_ORDERS", "No matching orders to update");
	}
	return done;
}

const refundGemsOf = (o: ExchangeOrderLean): number => {
	if (o.type !== "Withdraw Gems") {
		return 0;
	}
	return (
		o.gemsSpent ||
		Math.round((o.amount / SCRAP_PER_REFINED) * WITHDRAW_GEMS_PER_REFINED)
	);
};

/** Return reserved stock of refunded orders. */
async function releaseStock(
	orders: ExchangeOrderLean[],
	session: ClientSession
): Promise<void> {
	const back = { key: 0, refined: 0 };
	for (const o of orders) {
		back[o.type === "Buy Keys" ? "key" : "refined"] += o.stockReserved ?? 0;
	}
	for (const type of ["key", "refined"] as const) {
		if (back[type]) {
			// biome-ignore lint/performance/noAwaitInLoops: two sequential writes in one transaction session
			await StockModel.updateOne(
				{ type },
				{ $inc: { quantity: back[type] } },
				{ session }
			);
		}
	}
}

/** Notifications (+ refunds) for one user's processed orders. */
async function settleUser(
	action: AdminOrderAction,
	uid: string,
	orders: ExchangeOrderLean[],
	session: ClientSession
): Promise<void> {
	const payload = { orders: orders.map((o) => String(o._id)) };
	if (action === "deliver") {
		await notify(
			{
				message:
					"Your gems exchange order has been delivered. If you did not receive it, please read https://titan.tf/help/article/10 or open a support ticket.",
				payload,
				recipientId: uid,
				title: "Order Delivered",
				type: "exchange.delivered",
			},
			session
		);
		return;
	}
	if (action === "fail") {
		await notify(
			{
				message:
					"Your gems exchange order could not be delivered. Please read https://titan.tf/help/article/9 for more information.",
				payload,
				recipientId: uid,
				title: "Order Failed",
				type: "exchange.failed",
			},
			session
		);
		return;
	}
	const gems = orders.reduce((sum, o) => sum + refundGemsOf(o), 0);
	await releaseStock(orders, session);
	for (const o of orders) {
		const back = refundGemsOf(o);
		if (back > 0) {
			// biome-ignore lint/performance/noAwaitInLoops: writes share one transaction session
			await credit(uid, "gems", back, {
				reason: "exchange.refund",
				ref: { id: o._id, type: "ExchangeOrder" },
				session,
			});
		}
	}
	await notify(
		{
			message:
				gems > 0
					? `Your gems exchange order failed and ${gems.toLocaleString("en-US")} gems have been refunded to your account. Please read https://titan.tf/help/article/9 for more information.`
					: "Your exchange order failed and has been marked as refunded. Please read https://titan.tf/help/article/9 for more information.",
			payload: { ...payload, gems },
			recipientId: uid,
			title: "Order Failed",
			type: "exchange.refunded",
		},
		session
	);
}

/* ------------------------- staff grants (edit.php) ------------------------ */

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
			reason: giveaway ? "promotion.gems" : "exchange.buy",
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
			reason: "exchange.buy-credits",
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
