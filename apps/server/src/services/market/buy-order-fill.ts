// Selling into a buy order: the seller's explicit "Sell now". In one
// transaction one unit of the best open order is taken, the item moves to
// the buyer and the seller is paid the order's price from escrow.
import type { SellToOrderResult } from "@hype/contracts/market-exchange";
import {
	InventoryItemModel,
	MarketBuyOrderModel,
	NotificationModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { handOver, pruneLoadout } from "../inventory";
import { brokenMessage, ITEM_BROKEN, isBroken } from "../inventory/broken";
import { inventoryCopies } from "../inventory/item-copies";
import {
	ITEM_STACK,
	isStack,
	NOT_STACK,
	stackMessage,
} from "../inventory/old-stack";
import {
	ITEM_WRAPPED,
	isWrapped,
	NOT_WRAPPED,
	wrappedMessage,
} from "../inventory/wrapped";
import { bestOrderFor, type OrderLean } from "./buy-order-views";
import {
	type Actor,
	asCopy,
	copyLabel,
	dollars,
	type Id,
	itemLabel,
	loadItemViews,
	MarketError,
	notify,
	type ObjectId,
	type Session,
	toObjectId,
} from "./common";
import { afterItemWrite, paySeller, recordSale } from "./settlement";
import { assertItemMarketable } from "./tradable";
import { assertTransferAllowed } from "./transfer-guard";

const ORDER_REF = "MarketBuyOrder";

/** In-app only: the seller just pressed the button and has the answer on screen. */
async function noteOwnSale(
	sellerId: Id,
	message: string,
	payload: Record<string, unknown>,
	session: Session
) {
	await NotificationModel.insertMany(
		[
			{
				category: "market",
				message,
				payload,
				push: false,
				recipientId: toObjectId(sellerId),
				title: "Item Sold on the Market",
				type: "market.listing.sold",
			},
		],
		{ session }
	);
}

async function sellInTransaction(
	actor: Actor,
	inventoryItemId: Id,
	minPriceCents: number,
	session: Session
): Promise<SellToOrderResult & { itemId: ObjectId }> {
	const inv = await InventoryItemModel.findOne(
		{ _id: toObjectId(inventoryItemId), userId: actor.userId },
		null,
		{ session }
	).lean();
	if (!inv) {
		throw new MarketError(
			404,
			"NOT_FOUND",
			"That item is not in your inventory."
		);
	}
	if (inv.favourite) {
		throw new MarketError(
			409,
			"FAVOURITE",
			"Favourited items cannot be sold. Unfavourite it first."
		);
	}
	// A wrapped present (#1351) is traded or sent, never sold.
	if (isWrapped(inv)) {
		throw new MarketError(409, ITEM_WRAPPED, wrappedMessage("sold"));
	}
	// It can wear out in game after the page picked it: say why.
	if (isBroken(inv)) {
		throw new MarketError(409, ITEM_BROKEN, brokenMessage("sold"));
	}
	// The order pays for one unit, the whole row would go.
	if (isStack(inv)) {
		throw new MarketError(409, ITEM_STACK, stackMessage(inv, "sold"));
	}
	// Earned and season Flair never turns into credits.
	await assertItemMarketable(inv.itemId, session);
	const now = new Date();
	// Never the seller's own order, never an expired one, never the order of
	// a banned buyer: that one is passed over, the next best is taken.
	const best = await bestOrderFor(inv.itemId, actor.userId, now, {
		minPrice: minPriceCents,
		session,
	});
	if (!best) {
		const top = await bestOrderFor(inv.itemId, actor.userId, now, { session });
		throw new MarketError(
			409,
			"NO_BUY_ORDER",
			top
				? `That buy order is gone. The highest is now ${dollars(top.price)}.`
				: "That buy order is gone. Nobody is waiting for this item right now.",
			{ topOrder: top?.price ?? null }
		);
	}
	// Take one unit, only if the order is still exactly as read. Two sellers
	// cannot take the same unit: the second write conflicts, its transaction
	// runs again and reads the order as the first one left it.
	const last = best.remaining === 1;
	const order = await MarketBuyOrderModel.findOneAndUpdate(
		{ _id: best._id, remaining: best.remaining, status: "open" },
		{
			$inc: { filled: 1, remaining: -1 },
			...(last ? { $set: { closedAt: now, status: "filled" } } : {}),
		},
		{ returnDocument: "after", session }
	).lean<OrderLean>();
	if (!order) {
		throw new MarketError(
			409,
			"NO_BUY_ORDER",
			"That buy order was just filled. Try again."
		);
	}
	// An order placed before a ban buys nothing after it. The pick above has
	// passed over banned buyers; this is the check every move asks, on the
	// order as it was written: a refusal aborts the transaction and the unit
	// stays in the order.
	await assertTransferAllowed({
		actor,
		givers: [{ steamId: order.steamId, userId: order.userId }],
		kind: "market",
		now,
		session,
	});
	const copies = await inventoryCopies([inv._id], actor.userId, session);
	// The item goes to the buyer through the item gateway (a `sold` history
	// entry at the order's price): owner-scoped, so it can leave the seller once.
	const moved = await handOver(
		inv._id,
		actor.userId,
		{ steamId: order.steamId ?? null, userId: order.userId },
		{
			actorId: actor.userId,
			event: "sold",
			price: order.price,
			ref: { id: order._id, type: ORDER_REF },
			via: "buy-order",
		},
		session,
		{ favourite: { $ne: true }, ...NOT_STACK, ...NOT_WRAPPED }
	);
	if (moved === null) {
		throw new MarketError(409, "CONFLICT", "That item is no longer available.");
	}
	await pruneLoadout(actor.userId, { itemIds: [inv.itemId], session });
	// Paid from escrow: these credits left the buyer when the order was placed.
	const { fee, net } = await paySeller(actor.userId, order.price, {
		meta: { from: String(order.userId), inventoryItemId: String(inv._id) },
		reason: "market.buyorder.fill",
		ref: { id: order._id, type: ORDER_REF },
		session,
	});
	const saleId = await recordSale(
		{
			buyerId: order.userId,
			buyOrderId: order._id,
			fee,
			itemId: inv.itemId,
			price: order.price,
			sellerId: actor.userId,
			soldAt: now,
			source: "buy_order",
		},
		session
	);
	const items = await loadItemViews([inv.itemId], session);
	const item = asCopy(
		items.get(String(inv.itemId)),
		copies.get(String(inv._id))
	);
	const label = itemLabel(item);
	const sold = copyLabel(item);
	const payload = {
		href: `/market/${String(inv.itemId)}`,
		orderId: String(order._id),
		saleId,
	};
	await notify(
		[
			{
				category: "market",
				message: `Your buy order bought one ${sold} for ${dollars(order.price)}. It is in your inventory. ${
					order.remaining > 0
						? `${order.remaining} more wanted.`
						: "The order is complete."
				}`,
				payload,
				recipientId: order.userId,
				senderId: actor.userId,
				title: "Buy Order Filled",
				type: "market.buyorder.filled",
			},
		],
		session
	);
	await noteOwnSale(
		actor.userId,
		`You sold one ${sold} to a buy order. Your account has been credited ${dollars(net)}.`,
		payload,
		session
	);
	return { fee, item, itemId: inv.itemId, label, net, price: order.price };
}

/**
 * Sell an inventory item into the best open buy order at or above
 * `minPriceCents` (the price the seller was shown). The sale pays that
 * order's price: the price of the order that was there first.
 */
export async function sellToBuyOrder(
	actor: Actor,
	inventoryItemId: Id,
	minPriceCents: number
): Promise<SellToOrderResult> {
	if (!Number.isSafeInteger(minPriceCents) || minPriceCents < 1) {
		throw new MarketError(400, "INVALID_PRICE", "Price must be above $0.00.");
	}
	const { itemId: _itemId, ...result } = await afterItemWrite(
		withTransaction((session) =>
			sellInTransaction(actor, inventoryItemId, minPriceCents, session)
		),
		(sold) => sold?.itemId
	);
	return result;
}
