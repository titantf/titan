// TF2 keys / refined bought with real money (keys.php / ref.php, replacing
// paypal.me): an "awaiting payment" order priced from stock, a server-created
// Polar checkout, and the webhook marking it paid.
import {
	ExchangeOrderModel,
	mongoose,
	StockModel,
	type StockType,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { CommerceError } from "./errors";
import {
	assertAmount,
	type ExchangeOrderLean,
	serializeOrder,
} from "./exchange";
import { alertExchangeOrder } from "./exchange-alert";
import { type BotItems, freeCopies, stockTypeOf } from "./item-stock";
import { releaseStock } from "./order-settle";
import { assertTradeUrl } from "./trade-url";
import type { ClientSession, ObjectId } from "./types";
import { getProfileByUserId } from "./users";

type Id = string | ObjectId;

const outOfStock = () =>
	new CommerceError(409, "OUT_OF_STOCK", "Not enough stock");

/**
 * The player's earlier unpaid orders of this type stop holding stock: one
 * player holds what their newest checkout asks for, not more with every try.
 * The orders stay, so a payment that still comes in is not lost.
 */
async function endOlderHolds(
	userId: Id,
	type: ExchangeOrderLean["type"],
	session: ClientSession
): Promise<void> {
	const older = await ExchangeOrderModel.find(
		{
			status: "awaiting_payment",
			stockReserved: { $gt: 0 },
			type,
			userId,
		},
		null,
		{ session }
	).lean<ExchangeOrderLean[]>();
	if (older.length === 0) {
		return;
	}
	await releaseStock(older, session);
	await ExchangeOrderModel.updateMany(
		{ _id: { $in: older.map((order) => order._id) } },
		{ $set: { stockReserved: 0 } },
		{ session }
	);
}

/**
 * keys.php / ref.php: create an "awaiting payment" order priced from stock.
 * The stock is held from here on, so two buyers never both pay for the last
 * key; it comes back when the checkout is not made or never paid. While the
 * bot hands out its items for gems too (`bot`), there must also be a copy that
 * nobody else gets. The caller creates the Polar checkout; the webhook marks
 * it paid.
 */
export async function createTf2Order(
	userId: Id,
	kind: StockType,
	quantity: number,
	bot?: BotItems
) {
	assertAmount(quantity);
	const profile = await getProfileByUserId(userId);
	assertTradeUrl(profile);
	const type = kind === "key" ? "Buy Keys" : "Buy Refined";
	const order = await withTransaction(async (session) => {
		await endOlderHolds(userId, type, session);
		const stock = await StockModel.findOne({ type: kind }, null, {
			session,
		}).lean<{ priceCents: number }>();
		if (!stock || stock.priceCents <= 0) {
			throw new CommerceError(409, "NOT_AVAILABLE", "Not available right now");
		}
		if (bot && bot.delivery !== "off" && bot.readable) {
			const free = await freeCopies(bot.copies, session);
			if (free.filter((copy) => stockTypeOf(copy) === kind).length < quantity) {
				throw outOfStock();
			}
		}
		const held = await StockModel.updateOne(
			{ quantity: { $gte: quantity }, type: kind },
			{ $inc: { quantity: -quantity } },
			{ session }
		);
		if (held.modifiedCount === 0) {
			throw outOfStock();
		}
		const [created] = await ExchangeOrderModel.create(
			[
				{
					amount: quantity,
					priceCents: quantity * stock.priceCents,
					status: "awaiting_payment",
					steamId: profile.steamId,
					stockReserved: quantity,
					type,
					userId,
				},
			],
			{ session }
		);
		if (!created) {
			throw new Error("order insert failed");
		}
		return created;
	});
	return serializeOrder(order.toObject());
}

/**
 * Mark a TF2 order paid (webhook). Its stock is held since it was made; one
 * without a hold (`endOlderHolds`) takes it now when available. Idempotent for the payment that paid it; a second, different payment for an order that
 * is no longer awaiting payment (paid twice, or cancelled) is refused so its
 * PaymentOrder is recorded as failed for staff to refund, not as fulfilled.
 */
export async function markTf2OrderPaid(
	orderId: string,
	userId: string,
	paidCents: number,
	paymentOrderId: ObjectId,
	session: ClientSession
): Promise<{ ok: boolean; reason?: string }> {
	if (!mongoose.Types.ObjectId.isValid(orderId)) {
		return { ok: false, reason: "invalid order id" };
	}
	const order = await ExchangeOrderModel.findOne(
		{ _id: orderId, userId },
		null,
		{ session }
	).lean<ExchangeOrderLean>();
	if (!order) {
		return { ok: false, reason: "order not found for customer" };
	}
	if (order.status !== "awaiting_payment") {
		return order.paymentOrderId &&
			String(order.paymentOrderId) === String(paymentOrderId)
			? { ok: true, reason: "already processed" }
			: { ok: false, reason: `exchange order already ${order.status}` };
	}
	if (paidCents < (order.priceCents ?? 0)) {
		return { ok: false, reason: "paid amount below order price" };
	}
	const kind: StockType = order.type === "Buy Keys" ? "key" : "refined";
	const reserved =
		(order.stockReserved ?? 0) >= order.amount ||
		(await StockModel.findOneAndUpdate(
			{ quantity: { $gte: order.amount }, type: kind },
			{ $inc: { quantity: -order.amount } },
			{ session }
		));
	await ExchangeOrderModel.updateOne(
		{ _id: order._id, status: "awaiting_payment" },
		{
			$set: {
				note: reserved ? "" : "paid while out of stock",
				paymentOrderId,
				status: "pending",
				stockReserved: reserved ? order.amount : 0,
			},
		},
		{ session }
	);
	return { ok: true };
}

/**
 * After the payment's transaction committed: a TF2 order that just became
 * paid ("pending") waits for staff to deliver it, so they get an alert
 * (#186). `fulfilment` is what ./polar recorded, or false when nothing was
 * fulfilled. Runs in the background and never throws.
 */
export function alertPaidTf2Order(fulfilment: unknown): void {
	const { exchangeOrderId, ok, reason } = (fulfilment || {}) as {
		exchangeOrderId?: unknown;
		ok?: unknown;
		reason?: unknown;
	};
	// A replay ("already processed") was alerted the first time.
	if (ok !== true || reason || typeof exchangeOrderId !== "string") {
		return;
	}
	ExchangeOrderModel.findOne({ _id: exchangeOrderId, status: "pending" })
		.select({ amount: 1, type: 1 })
		.lean<Pick<ExchangeOrderLean, "_id" | "amount" | "type">>()
		.then((order) => {
			if (order) {
				const { amount, type } = order;
				alertExchangeOrder({ amount, id: String(order._id), type });
			}
		})
		.catch(() => undefined);
}

/** Removes one unpaid order and puts what it held back in stock, once. */
const dropUnpaid = (filter: {
	_id: string | ObjectId;
	userId?: Id;
}): Promise<boolean> =>
	withTransaction(async (session) => {
		const order = await ExchangeOrderModel.findOneAndDelete(
			{ ...filter, status: "awaiting_payment" },
			{ session }
		).lean<ExchangeOrderLean | null>();
		if (order) {
			await releaseStock([order], session);
		}
		return order !== null;
	});

/**
 * Remove a TF2 order whose card checkout could not be made (./checkout).
 * Only while it awaits payment: nothing was charged for it, the same rule as
 * `expireUnpaidOrders`. Safe to repeat.
 */
export const dropUnstartedOrder = (
	orderId: string,
	userId: Id
): Promise<boolean> => dropUnpaid({ _id: orderId, userId });

/** An unpaid card checkout is dropped after this long: Polar's page ends then. */
export const UNPAID_ORDER_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Remove TF2 orders whose card checkout was never paid (awaiting_payment for
 * longer than `maxAgeMs`) and put what they held back in stock. Nothing was
 * charged, so this is safe and idempotent. Late payments are still recorded on the
 * PaymentOrder ledger (status "failed") for manual handling.
 */
export async function expireUnpaidOrders(
	maxAgeMs = UNPAID_ORDER_MAX_AGE_MS,
	now = new Date()
): Promise<number> {
	const old = await ExchangeOrderModel.find(
		{
			date: { $lt: new Date(now.getTime() - maxAgeMs) },
			status: "awaiting_payment",
		},
		{ _id: 1 }
	).lean<{ _id: ObjectId }[]>();
	let dropped = 0;
	for (const { _id } of old) {
		// biome-ignore lint/performance/noAwaitInLoops: each order and its stock in one transaction, all on the same stock row
		if (await dropUnpaid({ _id })) {
			dropped += 1;
		}
	}
	return dropped;
}
