// Buy orders of the Marketplace: a standing offer to buy an item at a price.
//
// Escrow: placing an order takes `price × quantity` out of the buyer's
// credits at once. While the order is open it holds exactly
// `price × remaining`; a fill pays one `price` to the seller
// (./buy-order-fill.ts), a cancel or the expiry gives the rest back. Nothing
// else moves these credits, so credits of all players + `price × remaining`
// of all open orders never changes (buy-orders.conservation.test.ts).
//
// Matching is explicit, never in the background: a seller chooses to sell
// into the best open order and is paid that order's price.
import {
	BUY_ORDER_MAX_OPEN,
	BUY_ORDER_MAX_QUANTITY,
	BUY_ORDER_TTL_DAYS,
	type BuyOrder,
} from "@hype/contracts/market-exchange";
import {
	MarketBuyOrderModel,
	MarketListingModel,
	mongoose,
	StoreItemModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";
import { credit, debit } from "@hype/db/lib/wallet";

import { logEvent } from "../../lib/request-log";
import { heldBy, type OrderLean, toOrderView } from "./buy-order-views";
import {
	type Actor,
	dollars,
	type Id,
	itemLabel,
	loadItemViews,
	MarketError,
	notify,
	type ObjectId,
	type Session,
	toItemView,
	toObjectId,
} from "./common";
import { assertKept } from "./kept";
import { referencePrice, validateListingPrice } from "./price-cap";
import { DAY_MS } from "./price-math";
import { afterItemWrite } from "./settlement";
import { assertAskable, assertMarketable } from "./tradable";
import { assertTransferAllowed } from "./transfer-guard";

const ORDER_REF = "MarketBuyOrder";
export const BUY_ORDER_TTL_MS = BUY_ORDER_TTL_DAYS * DAY_MS;

const orderExists = () =>
	new MarketError(
		409,
		"ORDER_EXISTS",
		"You already have a buy order for this item. Cancel it to place a new one."
	);

export interface PlaceOrderInput {
	/** Place it although a listing is for sale at or below this price. */
	allowAboveListing?: boolean;
	itemId: Id;
	priceCents: number;
	quantity: number;
}

/** The limits of one player: one open order per item, BUY_ORDER_MAX_OPEN in all. */
async function assertRoom(actor: Actor, itemId: ObjectId, session: Session) {
	const mine = await MarketBuyOrderModel.find(
		{ status: "open", userId: toObjectId(actor.userId) },
		{ itemId: 1 },
		{ session }
	)
		.limit(BUY_ORDER_MAX_OPEN + 1)
		.lean<{ itemId: ObjectId }[]>();
	if (mine.some((o) => String(o.itemId) === String(itemId))) {
		throw orderExists();
	}
	if (mine.length >= BUY_ORDER_MAX_OPEN) {
		throw new MarketError(
			409,
			"TOO_MANY_ORDERS",
			`You can have ${BUY_ORDER_MAX_OPEN} open buy orders. Cancel one first.`
		);
	}
}

/** A listing of another player at or below the price: the buyer is told first. */
async function assertNoCheaperListing(
	actor: Actor,
	itemId: ObjectId,
	priceCents: number,
	session: Session
) {
	const cheaper = await MarketListingModel.findOne(
		{
			forItems: { $ne: true },
			itemId,
			price: { $lte: priceCents },
			sellerId: { $ne: toObjectId(actor.userId) },
			status: "active",
		},
		{ price: 1 },
		{ session }
	)
		.sort({ price: 1, _id: 1 })
		.lean<{ _id: ObjectId; price: number }>();
	if (cheaper) {
		throw new MarketError(
			409,
			"LISTING_CHEAPER",
			`One is for sale at ${dollars(cheaper.price)}, at or below your price. Buy it now, or place the order anyway.`,
			{ listingId: String(cheaper._id), price: cheaper.price }
		);
	}
}

async function placeInTransaction(
	actor: Actor,
	input: PlaceOrderInput,
	session: Session
): Promise<BuyOrder> {
	const itemId = toObjectId(input.itemId);
	const def = await StoreItemModel.findById(itemId, null, { session }).lean();
	if (!def) {
		throw new MarketError(404, "NOT_FOUND", "Unknown item.");
	}
	await assertTransferAllowed({
		actor,
		creditsFrom: [actor],
		kind: "market",
		session,
	});
	await assertKept(actor, session);
	// Earned and season Flair never reaches the Marketplace.
	assertMarketable(def);
	assertAskable(def);
	if (
		!Number.isSafeInteger(input.quantity) ||
		input.quantity < 1 ||
		input.quantity > BUY_ORDER_MAX_QUANTITY
	) {
		throw new MarketError(
			400,
			"INVALID_QUANTITY",
			`Enter a quantity from 1 to ${BUY_ORDER_MAX_QUANTITY}.`
		);
	}
	// The same cap as a listing: at most 2× the shop price.
	validateListingPrice(input.priceCents, await referencePrice(def, session));
	const total = input.priceCents * input.quantity;
	if (!Number.isSafeInteger(total)) {
		throw new MarketError(400, "INVALID_PRICE", "That order is too large.");
	}
	await assertRoom(actor, itemId, session);
	if (!input.allowAboveListing) {
		await assertNoCheaperListing(actor, itemId, input.priceCents, session);
	}
	const now = new Date();
	const _id = new mongoose.Types.ObjectId();
	// Escrow: the whole amount leaves the balance now ($gte guard: never more
	// than the buyer has), in the transaction that creates the order.
	await debit(actor.userId, "credits", total, {
		meta: {
			itemId: String(itemId),
			price: input.priceCents,
			quantity: input.quantity,
		},
		reason: "market.buyorder.place",
		ref: { id: _id, type: ORDER_REF },
		session,
	});
	const [order] = await MarketBuyOrderModel.create(
		[
			{
				_id,
				expiresAt: new Date(now.getTime() + BUY_ORDER_TTL_MS),
				itemId,
				price: input.priceCents,
				quantity: input.quantity,
				remaining: input.quantity,
				steamId: actor.steamId ?? undefined,
				userId: actor.userId,
			},
		],
		{ session }
	);
	if (!order) {
		throw new Error("Buy order insert failed");
	}
	return toOrderView(order.toObject() as unknown as OrderLean, toItemView(def));
}

/** Place a buy order: the credits for all of it are held from now on. */
export function placeBuyOrder(
	actor: Actor,
	input: PlaceOrderInput
): Promise<BuyOrder> {
	return afterItemWrite(
		withTransaction((session) =>
			placeInTransaction(actor, input, session)
		).catch((error: unknown) => {
			// The unique {userId, itemId} index of open orders refused a second one.
			throw isDuplicateKeyError(error) ? orderExists() : error;
		}),
		() => input.itemId
	);
}

/**
 * Close an open order and give back what it still holds. The update is
 * conditional on the state that was read (`open`, same `remaining`), so the
 * refund is computed from exactly what is closed and can happen only once.
 */
export async function closeOrder(
	order: OrderLean,
	status: "cancelled" | "expired",
	now: Date,
	session: Session
): Promise<OrderLean | null> {
	const refund = heldBy(order);
	const closed = await MarketBuyOrderModel.findOneAndUpdate(
		{ _id: order._id, remaining: order.remaining, status: "open" },
		{ $set: { closedAt: now, refunded: refund, status } },
		{ returnDocument: "after", session }
	).lean<OrderLean>();
	if (!closed) {
		return null;
	}
	if (refund > 0) {
		await credit(order.userId, "credits", refund, {
			meta: { price: order.price, remaining: order.remaining },
			reason:
				status === "cancelled"
					? "market.buyorder.cancel"
					: "market.buyorder.expire",
			ref: { id: order._id, type: ORDER_REF },
			session,
		});
	}
	return closed;
}

/** Cancel the caller's own open order: what it holds returns to their credits. */
export function cancelBuyOrder(actor: Actor, orderId: Id): Promise<BuyOrder> {
	let itemId: ObjectId | null = null;
	return afterItemWrite(
		withTransaction(async (session) => {
			// Ownership is part of the filter: nobody cancels another player's order.
			const order = await MarketBuyOrderModel.findOne(
				{ _id: toObjectId(orderId), userId: toObjectId(actor.userId) },
				null,
				{ session }
			).lean<OrderLean>();
			if (!order) {
				throw new MarketError(
					404,
					"NOT_FOUND",
					"That buy order does not exist."
				);
			}
			({ itemId } = order);
			const items = await loadItemViews([order.itemId], session);
			const item = items.get(String(order.itemId)) ?? null;
			if (order.status === "cancelled") {
				// A repeated cancel: the order as it is, nothing moves again.
				return toOrderView(order, item);
			}
			if (order.status !== "open") {
				throw new MarketError(
					409,
					"ORDER_CLOSED",
					`This buy order is already ${order.status}.`
				);
			}
			const closed = await closeOrder(order, "cancelled", new Date(), session);
			if (!closed) {
				throw new MarketError(
					409,
					"CONFLICT",
					"This buy order just changed. Reload and try again."
				);
			}
			return toOrderView(closed, item);
		}),
		() => itemId
	);
}

/** Expire one due order in its own transaction. Returns the refund, or null. */
function expireOne(_id: ObjectId, itemId: ObjectId, now: Date) {
	return afterItemWrite(
		withTransaction(async (session) => {
			const order = await MarketBuyOrderModel.findOne(
				{ _id, expiresAt: { $lte: now }, status: "open" },
				null,
				{ session }
			).lean<OrderLean>();
			const closed = order
				? await closeOrder(order, "expired", now, session)
				: null;
			if (!closed) {
				return null;
			}
			const refund = closed.refunded ?? 0;
			const items = await loadItemViews([closed.itemId], session);
			await notify(
				[
					{
						category: "market",
						message: `Your buy order for ${itemLabel(items.get(String(closed.itemId)))} expired after ${BUY_ORDER_TTL_DAYS} days. ${dollars(refund)} is back in your balance.`,
						payload: { href: "/market/orders", orderId: String(closed._id) },
						recipientId: closed.userId,
						title: "Buy Order Expired",
						type: "market.buyorder.expired",
					},
				],
				session
			);
			return refund;
		}),
		() => itemId
	);
}

interface DueOrder {
	_id: ObjectId;
	itemId: ObjectId;
}

export interface ExpireOrdersResult {
	expired: number;
	/** Orders that could not be closed; the next run tries them again. */
	failed: number;
	refunded: number;
}

/**
 * Job: close orders past their 30 days, refund what they hold, tell the buyer.
 * One that fails does not hold up the others.
 */
export async function expireBuyOrders(
	now = new Date(),
	batch = 200
): Promise<ExpireOrdersResult> {
	const result: ExpireOrdersResult = { expired: 0, failed: 0, refunded: 0 };
	let after: ObjectId | null = null;
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: batched sweep
		const due: DueOrder[] = await MarketBuyOrderModel.find(
			{
				expiresAt: { $lte: now },
				status: "open",
				...(after ? { _id: { $gt: after } } : {}),
			},
			{ _id: 1, itemId: 1 }
		)
			.sort({ _id: 1 })
			.limit(batch)
			.lean<DueOrder[]>();
		for (const { _id, itemId } of due) {
			try {
				// biome-ignore lint/performance/noAwaitInLoops: one small transaction per order keeps the sweep idempotent
				const back = await expireOne(_id, itemId, now);
				// Counted after the commit: a retried transaction counts once.
				if (back !== null) {
					result.expired += 1;
					result.refunded += back;
				}
			} catch (error) {
				result.failed += 1;
				logEvent(
					"error",
					{ action: "market.buy_order_expire_failed", orderId: String(_id) },
					error
				);
			}
		}
		if (due.length < batch) {
			return result;
		}
		after = due.at(-1)?._id ?? null;
	}
}
