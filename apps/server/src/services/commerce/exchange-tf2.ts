// TF2 keys / refined bought with real money (keys.php / ref.php, replacing
// paypal.me): an "awaiting payment" order priced from stock, a server-created
// Polar checkout, and the webhook marking it paid.
import type { StockType } from "@hype/db";
import { ExchangeOrderModel, mongoose, StockModel } from "@hype/db";
import { CommerceError } from "./errors";
import type { ExchangeOrderLean } from "./exchange";
import { assertAmount, serializeOrder } from "./exchange";
import type { ClientSession, ObjectId } from "./types";
import { getProfileByUserId } from "./users";

type Id = string | ObjectId;

/**
 * keys.php / ref.php: create an "awaiting payment" order priced from stock.
 * The caller creates the Polar checkout; the webhook marks it paid.
 */
export async function createTf2Order(
	userId: Id,
	kind: StockType,
	quantity: number
) {
	assertAmount(quantity);
	const profile = await getProfileByUserId(userId);
	if (!profile.tradeUrl) {
		throw new CommerceError(
			400,
			"TRADE_URL_REQUIRED",
			"Set your Steam trade offer URL in settings first"
		);
	}
	const stock = await StockModel.findOne({ type: kind }).lean<{
		priceCents: number;
		quantity: number;
	}>();
	if (!stock || stock.priceCents <= 0) {
		throw new CommerceError(409, "NOT_AVAILABLE", "Not available right now");
	}
	if (quantity > stock.quantity) {
		throw new CommerceError(409, "OUT_OF_STOCK", "Not enough stock");
	}
	const order = await ExchangeOrderModel.create({
		amount: quantity,
		priceCents: quantity * stock.priceCents,
		status: "awaiting_payment",
		steamId: profile.steamId,
		type: kind === "key" ? "Buy Keys" : "Buy Refined",
		userId,
	});
	return serializeOrder(order.toObject());
}

/** Mark a TF2 order paid (webhook). Reserves stock when available. Idempotent. */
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
		return { ok: true, reason: "already processed" };
	}
	if (paidCents < (order.priceCents ?? 0)) {
		return { ok: false, reason: "paid amount below order price" };
	}
	const kind: StockType = order.type === "Buy Keys" ? "key" : "refined";
	const reserved = await StockModel.findOneAndUpdate(
		{ quantity: { $gte: order.amount }, type: kind },
		{ $inc: { quantity: -order.amount } },
		{ session }
	);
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

/** An unpaid card checkout is dropped after this long. */
export const UNPAID_ORDER_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Remove TF2 orders whose card checkout was never paid (awaiting_payment for
 * longer than `maxAgeMs`). Nothing was reserved or charged, so deleting them
 * is safe and idempotent. Late payments are still recorded on the
 * PaymentOrder ledger (status "failed") for manual handling.
 */
export async function expireUnpaidOrders(
	maxAgeMs = UNPAID_ORDER_MAX_AGE_MS,
	now = new Date()
): Promise<number> {
	const { deletedCount } = await ExchangeOrderModel.deleteMany({
		date: { $lt: new Date(now.getTime() - maxAgeMs) },
		status: "awaiting_payment",
	});
	return deletedCount;
}
