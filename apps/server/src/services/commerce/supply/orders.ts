// Supply Store orders: buy an offer, list your orders, cancel one.
//
// A buy is one transaction: take a unit of limited stock (guarded `$inc`),
// take a slot of the per-player limit (guarded `$inc` on the buyer's counter
// row), charge the buyer through the shop purchase path (`executePurchase`,
// kind "supply", delivery deferred) and create the order, due at least a day
// later (nothing arrives at once). The stock and limit writes come first, so
// two buyers of the last unit conflict before either is charged. The buyer
// pays in the offer's currency (credits, or gems for the rarest drops).
import type {
	SupplyBuyRequest,
	SupplyBuyResult,
	SupplyCancelResult,
	SupplyOrders,
} from "@hype/contracts/supply";
import { SupplyOrderModel } from "@hype/db";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";
import { withTransaction } from "@hype/db/lib/tx";

import { CommerceError } from "../errors";
import { cleanItemName } from "../items";
import {
	executePurchase,
	type PurchaseResult,
	purchaseFingerprint,
	purchaseOnce,
} from "../purchase";
import { limitedItems } from "../sale-rules";
import { sortBy } from "../sort";
import { getProfileByUserId, getRecipient } from "../users";
import {
	ensureBuyerCount,
	purchaseLines,
	saleRefusal,
	takeAllowance,
	takeUnit,
} from "./buy-guards";
import { refundAndRelease } from "./delivery";
import { orderDeliveryHours } from "./delivery-times";
import { type Id, loadLineItems, type OrderLean, serializeOrders } from "./dto";
import { loadOffer } from "./offers";

const OBJECT_ID = /^[a-f0-9]{24}$/i;
const HOUR_MS = 3_600_000;
/**
 * Buyers of one limited offer all write its stock counter, so a drop is a
 * burst of write conflicts: retry more often than the default 5 before
 * answering 503 TRANSACTION_CONFLICT (nothing charged, safe to retry).
 */
const BUY_RETRIES = 10;

const orderNotFound = () =>
	new CommerceError(404, "ORDER_NOT_FOUND", "Order not found");

/**
 * POST /commerce/supply/offers/:id/buy. `requestId` is the request's
 * Idempotency-Key: a repeat returns the first order and charges nothing.
 */
export async function buySupplyOffer(
	userId: Id,
	offerId: string,
	input: SupplyBuyRequest,
	requestId: string,
	now = new Date()
): Promise<SupplyBuyResult> {
	// Ordering "for yourself" by picking yourself is a plain order.
	const recipientId =
		input.recipientId && input.recipientId !== String(userId)
			? input.recipientId
			: null;
	const expected = { currency: input.currency, price: input.price };
	const req = {
		fingerprint: purchaseFingerprint({
			items: [offerId, `${input.currency}:${input.price}`],
			kind: "supply",
			recipientId,
		}),
		requestId,
	};
	const result = await purchaseOnce(userId, req, async () => {
		const [buyer, offer] = await Promise.all([
			getProfileByUserId(userId),
			loadOffer(offerId),
		]);
		const refusal = saleRefusal(offer, expected, now);
		if (refusal) {
			throw refusal;
		}
		const recipient = recipientId ? await getRecipient(recipientId) : null;
		const items = await loadLineItems([offer]);
		const lines = purchaseLines(offer, items);
		await ensureBuyerCount(buyer.userId, offer._id);
		const afterCommit: (() => Promise<void>)[] = [];
		const purchase = await withTransaction(
			async (session): Promise<PurchaseResult> => {
				// The callback re-runs on a write conflict: start clean.
				afterCommit.length = 0;
				const stockTaken = await takeUnit(offer, expected, now, session);
				await takeAllowance(buyer.userId, offer, session, now);
				const charged = await executePurchase(buyer, req, {
					afterCommit: (fn) => {
						afterCommit.push(fn);
					},
					currency: offer.currency,
					deferDelivery: true,
					kind: "supply",
					lines,
					reason: "supply.order",
					recipient,
					session,
				});
				// The same transaction that took the copies: the same limits.
				const limited = await limitedItems(
					offer.items.map((l) => l.itemId),
					session
				);
				const [order] = await SupplyOrderModel.create(
					[
						{
							buyerId: buyer.userId,
							currency: offer.currency,
							deliverAt: new Date(
								now.getTime() +
									orderDeliveryHours(offer.deliveryHours) * HOUR_MS
							),
							items: offer.items.map((l) => {
								const item = items.get(String(l.itemId));
								return {
									image: item?.image ?? "",
									itemId: l.itemId,
									limited: limited.has(String(l.itemId)),
									name: item ? cleanItemName(item.name) : "",
									quality: item?.quality ?? "",
									quantity: l.quantity,
									type: item?.type ?? "",
								};
							}),
							offerId: offer._id,
							...(recipient && input.offFeed ? { offFeed: true } : {}),
							orderedAt: now,
							price: charged.total,
							purchaseId: charged.purchaseId,
							recipientId: recipient?.userId ?? buyer.userId,
							status: "queued",
							stockTaken,
							title: offer.title,
						},
					],
					{ session }
				);
				if (!order) {
					throw new Error("supply order insert failed");
				}
				return charged;
			},
			{ maxRetries: BUY_RETRIES }
		);
		for (const run of afterCommit) {
			// biome-ignore lint/performance/noAwaitInLoops: one best-effort counter bump
			await run();
		}
		return purchase;
	});
	// A purchase of kind "supply" always commits together with its order.
	const order = await SupplyOrderModel.findOne({
		purchaseId: result.purchaseId,
	}).lean<OrderLean>();
	const [dto] = await serializeOrders(order ? [order] : []);
	if (!dto) {
		throw orderNotFound();
	}
	return { order: dto, replayed: result.replayed };
}

/** GET /commerce/supply/orders: the buyer's orders, newest first. */
export async function listMyOrders(
	userId: Id,
	query: { cursor?: string; limit: number },
	now = new Date()
): Promise<SupplyOrders> {
	const docs = await SupplyOrderModel.find({
		buyerId: userId,
		...cursorFilter(query.cursor, "_id", -1),
	})
		.sort(sortBy(["_id", -1]))
		.limit(query.limit + 1)
		.lean<OrderLean[]>();
	const page = cursorPage(docs, query.limit, (d) => ({
		id: d._id,
		v: String(d._id),
	}));
	return {
		items: await serializeOrders(page.items),
		nextCursor: page.nextCursor,
		now: now.toISOString(),
	};
}

const NOT_CANCELLABLE: Record<string, string> = {
	delivered: "This order already arrived",
	failed: "Staff stopped this order. They will deliver or refund it.",
	refunded: "This order was already refunded",
};

/**
 * POST /commerce/supply/orders/:id/cancel: the buyer takes back a queued
 * order. Full price back, stock unit and limit slot returned, once: the
 * refund follows a `queued → cancelled` update that only one caller wins. A
 * repeat by the buyer returns the cancelled order with `refunded: 0`. Gems that
 * paid what the buyer still owed are not in `refunded`.
 */
export async function cancelSupplyOrder(
	userId: Id,
	orderId: string,
	now = new Date()
): Promise<SupplyCancelResult> {
	if (!OBJECT_ID.test(orderId)) {
		throw orderNotFound();
	}
	const { order, refunded } = await withTransaction(async (session) => {
		const current = await SupplyOrderModel.findOne(
			{ _id: orderId, buyerId: userId },
			null,
			{ session }
		).lean<OrderLean>();
		if (!current) {
			throw orderNotFound();
		}
		if (current.status === "cancelled") {
			return { order: current, refunded: 0 };
		}
		const cancelled =
			current.status === "queued"
				? await SupplyOrderModel.findOneAndUpdate(
						{ _id: current._id, buyerId: userId, status: "queued" },
						{
							$set: {
								cancelledAt: now,
								refundedAmount: current.price,
								status: "cancelled",
							},
						},
						{ returnDocument: "after", session }
					).lean<OrderLean>()
				: null;
		if (!cancelled) {
			throw new CommerceError(
				409,
				"ORDER_NOT_CANCELLABLE",
				NOT_CANCELLABLE[current.status] ??
					"This order can no longer be cancelled",
				{ details: { status: current.status } }
			);
		}
		const { amount, debtPaid } = await refundAndRelease(
			cancelled,
			session,
			"supply.cancel"
		);
		return { order: cancelled, refunded: amount - debtPaid };
	});
	const [dto] = await serializeOrders([order]);
	if (!dto) {
		throw orderNotFound();
	}
	return { order: dto, refunded };
}
