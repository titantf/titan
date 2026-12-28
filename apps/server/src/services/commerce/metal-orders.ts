// Metal orders: a player says how much Refined Metal they are sending to the
// site's Steam trade URL and gets a recorded order "waiting for staff to
// confirm your trade". Creating, cancelling, rejecting and expiring an order
// changes no balance. Only a staff confirmation credits anything, once, in
// the transaction that moves the order out of "awaiting_trade", with the
// same ledger reasons and the same audit row as the manual grants in
// ./exchange-admin (which stay as they are). No Steam bot is involved, and
// nothing here touches the card (Polar) orders.
import type {
	MetalCreditPackage,
	MetalDesk,
	MetalOrder,
	MetalOrderRequest,
	MetalQueueRow,
} from "@hype/contracts/exchange-hub";
import { METAL_ORDER_MAX_REFINED } from "@hype/contracts/exchange-hub";
import {
	ExchangeOrderModel,
	type ExchangeOrderType,
	ProfileModel,
} from "@hype/db";
import { runWithCommitHook, withTransaction } from "@hype/db/lib/tx";
import { credit } from "@hype/db/lib/wallet";

import { logStaffAction, type StaffActor } from "../admin/logs";
import {
	BUY_GEMS_PER_REFINED,
	MAX_EXCHANGE_AMOUNT,
	SITE_TRADE_URL,
} from "./constants";
import { CommerceError, isDuplicateKey } from "./errors";
import { type ExchangeOrderLean, orderDate, orderOnce } from "./exchange";
import { alertExchangeOrder } from "./exchange-alert";
import { sortBy } from "./sort";
import { assertTradeUrl } from "./trade-url";
import type { ObjectId } from "./types";
import { type CommerceProfile, getProfileByUserId, notify } from "./users";

type Id = string | ObjectId;

/** A waiting order closes by itself after this long. */
export const METAL_ORDER_TTL_HOURS = 48;
const TTL_MS = METAL_ORDER_TTL_HOURS * 60 * 60 * 1000;

/**
 * Credits for metal, in cents (the legacy "Store" table). All but the last
 * equal the gem rate converted at $0.30 per gem; 30 Refined pays $80 more.
 */
export const METAL_CREDIT_PACKAGES: MetalCreditPackage[] = [
	{ creditsCents: 81_000, refined: 3 },
	{ creditsCents: 216_000, refined: 8 },
	{ creditsCents: 405_000, refined: 15 },
	{ creditsCents: 648_000, refined: 24 },
	{ creditsCents: 818_000, refined: 30 },
];

const WAITING = "awaiting_trade" as const;
const METAL_TYPES: ExchangeOrderType[] = ["Buy Gems", "Buy Credits"];
const CANCELLED_NOTE = "Cancelled by you";
export const EXPIRED_NOTE = `Expired: no trade was confirmed within ${METAL_ORDER_TTL_HOURS} hours`;

/** No SITE_TRADE_URL setting: nowhere to send the metal, so no orders. */
const metalOrdersOff = () =>
	new CommerceError(
		503,
		"METAL_ORDERS_OFF",
		"Paying with Refined Metal is not offered on this site"
	);

const notWaiting = () =>
	new CommerceError(
		404,
		"NO_WAITING_ORDER",
		"This order is not waiting for confirmation any more"
	);

function stateOf(order: ExchangeOrderLean): MetalOrder["state"] {
	if (order.status === WAITING) {
		return "waiting";
	}
	return order.status === "delivered" ? "confirmed" : "closed";
}

export const toMetalOrder = (o: ExchangeOrderLean): MetalOrder => ({
	amount: o.amount,
	createdAt: orderDate(o).toISOString(),
	expiresAt: new Date(orderDate(o).getTime() + TTL_MS).toISOString(),
	id: String(o._id),
	note: o.note ?? "",
	refined: o.metalRefined ?? 0,
	state: stateOf(o),
	want: o.type === "Buy Credits" ? "credits" : "gems",
});

/** What an order pays on confirmation, or 400 when no such package exists. */
export function metalOrderValue(input: MetalOrderRequest): {
	amount: number;
	type: "Buy Gems" | "Buy Credits";
} {
	const { refined } = input;
	if (
		!Number.isSafeInteger(refined) ||
		refined <= 0 ||
		refined > METAL_ORDER_MAX_REFINED
	) {
		throw new CommerceError(
			400,
			"INVALID_AMOUNT",
			`Refined Metal must be between 1 and ${METAL_ORDER_MAX_REFINED}`
		);
	}
	if (input.want === "gems") {
		return { amount: refined * BUY_GEMS_PER_REFINED, type: "Buy Gems" };
	}
	const pack = METAL_CREDIT_PACKAGES.find((p) => p.refined === refined);
	if (!pack) {
		throw new CommerceError(
			400,
			"INVALID_PACKAGE",
			"Credits are sold for 3, 8, 15, 24 or 30 Refined Metal"
		);
	}
	return { amount: pack.creditsCents, type: "Buy Credits" };
}

/* --------------------------------- player --------------------------------- */

/**
 * Record a metal order. One waiting order per player (unique partial index on
 * ExchangeOrder); the same Idempotency-Key replays the same order.
 */
export function createMetalOrder(
	userId: Id,
	input: MetalOrderRequest,
	idempotencyKey: string,
	now = new Date()
) {
	if (!SITE_TRADE_URL) {
		return Promise.reject(metalOrdersOff());
	}
	const { amount, type } = metalOrderValue(input);
	const waiting = () =>
		new CommerceError(
			409,
			"METAL_ORDER_WAITING",
			"You already have an order waiting for confirmation. Cancel it first to place another."
		);
	return orderOnce(
		userId,
		{
			key: idempotencyKey,
			matches: (o) =>
				o.type === type &&
				o.amount === amount &&
				(o.metalRefined ?? 0) === input.refined,
		},
		async () => {
			// A waiting order past its time must not block a new one. Closing it is
			// not this request's own work, so its commit must not mark the
			// Idempotency-Key as done: a retry would get no order.
			await runWithCommitHook({ beforeCommit: () => Promise.resolve() }, () =>
				expireMetalOrders(now, { userId })
			);
			if (await ExchangeOrderModel.exists({ status: WAITING, userId })) {
				throw waiting();
			}
			const profile = await getProfileByUserId(userId);
			assertTradeUrl(profile);
			try {
				const order = await ExchangeOrderModel.create({
					amount,
					date: now,
					idempotencyKey,
					metalRefined: input.refined,
					status: WAITING,
					steamId: profile.steamId,
					type,
					userId,
				});
				// Saved: staff check the Steam trade and confirm it (#186).
				alertExchangeOrder({
					amount,
					id: String(order._id),
					metalRefined: input.refined,
					type,
				});
				return { order: toMetalOrder(order.toObject()), replayed: false };
			} catch (error) {
				// Lost a race: against this same request (orderOnce replays it) or
				// against another order of this player (the one-waiting index).
				const same =
					isDuplicateKey(error) &&
					(await ExchangeOrderModel.exists({ idempotencyKey, userId }));
				if (isDuplicateKey(error) && !same) {
					throw waiting();
				}
				throw error;
			}
		},
		(o) => ({ order: toMetalOrder(o), replayed: true })
	);
}

/**
 * The player takes their own waiting order back (nothing was credited). Taken
 * back already: the same answer, so a repeated call reads as done.
 */
export async function cancelMetalOrder(
	userId: Id,
	orderId: string,
	now = new Date()
) {
	const order = await ExchangeOrderModel.findOneAndUpdate(
		{ _id: orderId, status: WAITING, userId },
		{ $set: { handledAt: now, note: CANCELLED_NOTE, status: "failed" } },
		{ returnDocument: "after" }
	).lean<ExchangeOrderLean>();
	const cancelled =
		order ??
		(await ExchangeOrderModel.findOne({
			_id: orderId,
			metalRefined: { $gt: 0 },
			note: CANCELLED_NOTE,
			status: "failed",
			userId,
		}).lean<ExchangeOrderLean>());
	if (!cancelled) {
		throw notWaiting();
	}
	return { order: toMetalOrder(cancelled) };
}

/** GET /exchange/metal: rates, the caller's waiting order and their last closed one. */
export async function metalDesk(
	userId: Id,
	now = new Date()
): Promise<MetalDesk> {
	const [waiting, last] = await Promise.all([
		ExchangeOrderModel.findOne({
			date: { $gt: new Date(now.getTime() - TTL_MS) },
			status: WAITING,
			userId,
		}).lean<ExchangeOrderLean>(),
		ExchangeOrderModel.findOne({
			metalRefined: { $gt: 0 },
			status: { $ne: WAITING },
			type: { $in: METAL_TYPES },
			userId,
		})
			.sort(sortBy(["date", -1], ["_id", -1]))
			.lean<ExchangeOrderLean>(),
	]);
	return {
		creditPackages: METAL_CREDIT_PACKAGES,
		gemsPerRefined: BUY_GEMS_PER_REFINED,
		last: last ? toMetalOrder(last) : null,
		maxRefined: METAL_ORDER_MAX_REFINED,
		order: waiting ? toMetalOrder(waiting) : null,
		tradeUrl: SITE_TRADE_URL,
		ttlHours: METAL_ORDER_TTL_HOURS,
	};
}

/**
 * Close waiting orders older than the limit (job, and before a player places
 * a new order). Nothing was credited, so nothing is taken back. Closed and told
 * in one commit: no later sweep looks at a closed order again.
 */
export async function expireMetalOrders(
	now = new Date(),
	scope: { userId?: Id } = {}
): Promise<number> {
	const due = await ExchangeOrderModel.find(
		{
			...(scope.userId ? { userId: scope.userId } : {}),
			date: { $lte: new Date(now.getTime() - TTL_MS) },
			status: WAITING,
		},
		{ _id: 1, userId: 1 }
	)
		.limit(500)
		.lean<{ _id: ObjectId; userId: ObjectId }[]>();
	const closed = await Promise.all(
		due.map((order) =>
			withTransaction(async (session) => {
				const res = await ExchangeOrderModel.updateOne(
					{ _id: order._id, status: WAITING },
					{ $set: { handledAt: now, note: EXPIRED_NOTE, status: "failed" } },
					{ session }
				);
				// Only the caller that closed it tells the player (a job and a new
				// order can sweep at the same moment).
				if (res.modifiedCount !== 1) {
					return 0;
				}
				await notify(
					{
						message: `Your metal order was closed because no trade was confirmed within ${METAL_ORDER_TTL_HOURS} hours. Nothing was credited. If you did send the metal, open a support ticket.`,
						payload: { href: "/orders", orders: [String(order._id)] },
						recipientId: order.userId,
						title: "Metal order expired",
						type: "exchange.metal.expired",
					},
					session
				);
				return 1;
			})
		)
	);
	return closed.reduce<number>((sum, n) => sum + n, 0);
}

/* ---------------------------------- staff --------------------------------- */

/** Waiting metal orders, oldest first (admin queue). */
export async function metalQueue(now = new Date()): Promise<MetalQueueRow[]> {
	const orders = await ExchangeOrderModel.find({
		date: { $gt: new Date(now.getTime() - TTL_MS) },
		status: WAITING,
	})
		.sort(sortBy(["date", 1], ["_id", 1]))
		.limit(200)
		.lean<ExchangeOrderLean[]>();
	const profiles = await ProfileModel.find(
		{ userId: { $in: orders.map((o) => o.userId) } },
		"userId steamId name avatar tradeUrl"
	).lean<CommerceProfile[]>();
	const byUser = new Map(profiles.map((p) => [String(p.userId), p]));
	return orders.map((o) => {
		const p = byUser.get(String(o.userId));
		return {
			...toMetalOrder(o),
			user: {
				avatar: p?.avatar ?? "",
				id: String(o.userId),
				name: p?.name ?? "Unknown",
				steamId: p?.steamId ?? "",
				tradeUrl: p?.tradeUrl ?? "",
			},
		};
	});
}

/**
 * Staff saw the metal arrive: credit what the order states, once. The
 * conditional move out of "awaiting_trade" and the credit share a
 * transaction, so a second confirmation (double click, two staff) finds no
 * waiting order and credits nothing.
 */
export function confirmMetalOrder(
	orderId: string,
	actor: StaffActor,
	now = new Date()
) {
	return withTransaction(async (session) => {
		const order = await ExchangeOrderModel.findOneAndUpdate(
			{ _id: orderId, status: WAITING, type: { $in: METAL_TYPES } },
			{ $set: { handledAt: now, handledById: actor.id, status: "delivered" } },
			{ returnDocument: "after", session }
		).lean<ExchangeOrderLean>();
		if (!order) {
			throw notWaiting();
		}
		if (
			!Number.isSafeInteger(order.amount) ||
			order.amount <= 0 ||
			order.amount > MAX_EXCHANGE_AMOUNT
		) {
			throw new CommerceError(400, "INVALID_AMOUNT", "Invalid order amount");
		}
		const credits = order.type === "Buy Credits";
		const balance = await credit(
			order.userId,
			credits ? "credits" : "gems",
			order.amount,
			{
				meta: { by: String(actor.id), refined: order.metalRefined ?? 0 },
				reason: credits ? "exchange.buy-credits" : "exchange.buy",
				ref: { id: order._id, type: "ExchangeOrder" },
				session,
			}
		);
		const what = credits
			? `$${(order.amount / 100).toFixed(2)} credits`
			: `${order.amount.toLocaleString("en-US")} gems`;
		await logStaffAction(
			actor,
			`confirmed metal order ${String(order._id)} of "${String(order.userId)}": ${order.metalRefined ?? 0} refined received, credited ${what}`,
			{ session }
		);
		await notify(
			{
				message: `Your metal order was confirmed: ${what} were added to your account.`,
				payload: { href: "/orders", orders: [String(order._id)] },
				recipientId: order.userId,
				title: "Order Delivered",
				type: "exchange.delivered",
			},
			session
		);
		return { balance, order: toMetalOrder(order) };
	});
}

/** No matching trade: close the order with the reason. Nothing is credited. */
export function rejectMetalOrder(
	orderId: string,
	reason: string,
	actor: StaffActor,
	now = new Date()
) {
	return withTransaction(async (session) => {
		const order = await ExchangeOrderModel.findOneAndUpdate(
			{ _id: orderId, status: WAITING, type: { $in: METAL_TYPES } },
			{
				$set: {
					handledAt: now,
					handledById: actor.id,
					note: `Rejected: ${reason}`,
					status: "failed",
				},
			},
			{ returnDocument: "after", session }
		).lean<ExchangeOrderLean>();
		if (!order) {
			throw notWaiting();
		}
		await logStaffAction(
			actor,
			`rejected metal order ${String(order._id)} of "${String(order.userId)}" (${order.metalRefined ?? 0} refined stated): ${reason}`,
			{ session }
		);
		await notify(
			{
				message: `Your metal order was rejected: ${reason}. Nothing was credited.`,
				payload: { href: "/orders", orders: [String(order._id)] },
				recipientId: order.userId,
				title: "Metal order rejected",
				type: "exchange.metal.rejected",
			},
			session
		);
		return { order: toMetalOrder(order) };
	});
}
