// Read side of buy orders: the public depth list of one item, a player's own
// orders and what the signed-in viewer can do on an item page.

import {
	BUY_ORDER_DEPTH_LEVELS,
	BUY_ORDER_MAX_OPEN,
	type BuyOrder,
	type BuyOrderBook,
	type BuyOrderStatus,
	type ItemViewerState,
	type MyOrderBox,
	type MyOrdersSummary,
} from "@hype/contracts/market-exchange";
import type { CursorPage } from "@hype/contracts/pagination";
import { MarketBuyOrderModel } from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";

import { NOT_BROKEN } from "../inventory/broken";
import { NOT_STACK } from "../inventory/old-stack";
import { plainCopiesFirst } from "../inventory/plain-copies";
import { wornCopyIds } from "../inventory/worn-now";
import { NOT_WRAPPED } from "../inventory/wrapped";
import { cached } from "../stats/cache";
import {
	type Id,
	type ItemView,
	loadItemViews,
	type ObjectId,
	type Session,
	toObjectId,
} from "./common";
import { loadMoveRefusals } from "./item-refusals";
import { itemCache } from "./settlement";
import { transferBlocked } from "./transfer-guard";

export interface OrderLean {
	_id: ObjectId;
	closedAt?: Date | null;
	createdAt: Date;
	expiresAt: Date;
	filled: number;
	itemId: ObjectId;
	price: number;
	quantity: number;
	refunded?: number | null;
	remaining: number;
	status: BuyOrderStatus;
	steamId?: string | null;
	userId: ObjectId;
}

/** Credits an order holds: `price × remaining` while open, nothing once closed. */
export const heldBy = (order: {
	price: number;
	remaining: number;
	status: string;
}): number => (order.status === "open" ? order.price * order.remaining : 0);

export const toOrderView = (
	order: OrderLean,
	item: ItemView | null
): BuyOrder => ({
	closedAt: order.closedAt ? order.closedAt.toISOString() : null,
	createdAt: createdIsoOf(order),
	expiresAt: order.expiresAt.toISOString(),
	filled: order.filled,
	held: heldBy(order),
	id: String(order._id),
	item,
	price: order.price,
	quantity: order.quantity,
	refunded: order.refunded ?? 0,
	remaining: order.remaining,
	status: order.status,
});

const BOOK_TTL_MS = 15_000;
/** Price levels one item's book is summed over (far more than it shows). */
const BOOK_MAX_LEVELS = 500;

async function readBook(itemId: string): Promise<BuyOrderBook> {
	const levels = await MarketBuyOrderModel.aggregate<{
		_id: number;
		orders: number;
		quantity: number;
	}>([
		{
			$match: {
				expiresAt: { $gt: new Date() },
				itemId: toObjectId(itemId),
				status: "open",
			},
		},
		{
			$group: {
				_id: "$price",
				orders: { $sum: 1 },
				quantity: { $sum: "$remaining" },
			},
		},
		{ $sort: { _id: -1 } },
		{ $limit: BOOK_MAX_LEVELS },
	]);
	return {
		levels: levels
			.slice(0, BUY_ORDER_DEPTH_LEVELS)
			.map((l) => ({ price: l._id, quantity: l.quantity })),
		orders: levels.reduce((sum, l) => sum + l.orders, 0),
		wanted: levels.reduce((sum, l) => sum + l.quantity, 0),
	};
}

/** Open buy orders of one item by price, highest first. Nobody's name. */
export function orderBook(itemId: string): Promise<BuyOrderBook> {
	return cached(itemCache(itemId, "book"), BOOK_TTL_MS, () => readBook(itemId));
}

/** Orders read at a time while looking for one whose buyer may receive. */
export const ORDER_PICK_BATCH = 20;

interface OrderPick {
	itemId: Id;
	minPrice: number;
	now: Date;
	sellerId: Id;
	session?: Session;
}

/** The first order from `skip` on that a sale may reach, best first. */
async function pickOrder(
	pick: OrderPick,
	skip: number
): Promise<OrderLean | null> {
	const orders = await MarketBuyOrderModel.find(
		{
			expiresAt: { $gt: pick.now },
			itemId: toObjectId(pick.itemId),
			price: { $gte: pick.minPrice },
			remaining: { $gte: 1 },
			status: "open",
			userId: { $ne: toObjectId(pick.sellerId) },
		},
		null,
		pick.session ? { session: pick.session } : {}
	)
		.sort({ price: -1, createdAt: 1, _id: 1 })
		.skip(skip)
		.limit(ORDER_PICK_BATCH)
		.lean<OrderLean[]>();
	const blocked = await transferBlocked(
		orders.map((o) => ({ steamId: o.steamId, userId: o.userId })),
		pick.now,
		pick.session
	);
	const free = orders.find((_, i) => !blocked[i]);
	if (free || orders.length < ORDER_PICK_BATCH) {
		return free ?? null;
	}
	return pickOrder(pick, skip + ORDER_PICK_BATCH);
}

/**
 * The best open order a seller could sell into: highest price first, oldest
 * first at the same price, never the seller's own, never an expired one and
 * never one of a buyer nothing may reach right now (an active ban, by the
 * rules of ./transfer-guard.ts). Such an order stays as it is and is passed
 * over, so it cannot stand in front of the orders behind it. With `session`
 * the buyers are read in the caller's transaction.
 */
export function bestOrderFor(
	itemId: Id,
	sellerId: Id,
	now: Date,
	{ minPrice = 1, session }: { minPrice?: number; session?: Session } = {}
): Promise<OrderLean | null> {
	return pickOrder({ itemId, minPrice, now, sellerId, session }, 0);
}

/** Copies the viewer could sell: never a favourited or wrapped one or a stack. */
const SELLABLE_SCAN = 50;

interface SellCopy {
	_id: ObjectId;
	heldUntil?: Date | null;
	shiny?: boolean | null;
	unusual?: number | null;
}

/**
 * The copy "Sell now" takes: a plain one before a Shiny or Unusual one (an
 * order pays the price of a plain copy), then one that is not on hold, then
 * one that is not worn, so selling does not change the loadout. The oldest
 * of those.
 */
function copyToSell(
	copies: readonly SellCopy[],
	worn: ReadonlySet<string>,
	now: Date
): SellCopy | null {
	const rank = (copy: SellCopy): number =>
		(copy.shiny || copy.unusual ? 4 : 0) +
		(copy.heldUntil && copy.heldUntil > now ? 2 : 0) +
		(worn.has(String(copy._id)) ? 1 : 0);
	return copies.toSorted((a, b) => rank(a) - rank(b))[0] ?? null;
}

/** The viewer's own order on this item, what they own of it and the bid they could sell into. */
export async function itemViewerState(
	userId: Id,
	item: ItemView
): Promise<ItemViewerState> {
	const owner = toObjectId(userId);
	const itemId = toObjectId(item.id);
	const now = new Date();
	const [order, copies, best, refusals, worn] = await Promise.all([
		MarketBuyOrderModel.findOne({
			itemId,
			status: "open",
			userId: owner,
		}).lean<OrderLean>(),
		plainCopiesFirst<SellCopy>(
			{
				...NOT_BROKEN,
				...NOT_STACK,
				...NOT_WRAPPED,
				favourite: { $ne: true },
				itemId,
				userId: owner,
			},
			{ heldUntil: 1, shiny: 1, unusual: 1 },
			{ limit: SELLABLE_SCAN }
		),
		bestOrderFor(itemId, owner, now),
		loadMoveRefusals([itemId]),
		wornCopyIds(owner, [itemId]),
	]);
	// An item that cannot be sold (a medal, its switch is off) has none to sell.
	const pick = refusals.get(item.id)?.market
		? null
		: copyToSell(copies, worn, now);
	return {
		myOrder: order ? toOrderView(order, item) : null,
		owned: copies.length,
		sellInventoryItemId: pick ? String(pick._id) : null,
		sellMarks: pick
			? { shiny: Boolean(pick.shiny), unusual: Boolean(pick.unusual) }
			: null,
		sellNow: best?.price ?? null,
	};
}

const CLOSED: BuyOrderStatus[] = ["filled", "cancelled", "expired"];

/** The caller's buy orders, newest first: the open ones or the closed ones. */
export async function myOrders(
	userId: Id,
	box: MyOrderBox,
	cursor?: string,
	limit = 50
): Promise<CursorPage<BuyOrder>> {
	const docs = await MarketBuyOrderModel.find({
		$and: [
			{
				status: box === "open" ? "open" : { $in: CLOSED },
				userId: toObjectId(userId),
			},
			cursorFilter(cursor, "createdAt", -1),
		],
	})
		.sort([
			["createdAt", -1],
			["_id", -1],
		])
		.limit(limit + 1)
		.lean<OrderLean[]>();
	const page = cursorPage(docs, limit, (d) => ({ id: d._id, v: d.createdAt }));
	const items = await loadItemViews(page.items.map((d) => d.itemId));
	return {
		items: page.items.map((d) =>
			toOrderView(d, items.get(String(d.itemId)) ?? null)
		),
		nextCursor: page.nextCursor,
	};
}

/** Credits held by the caller's open orders (at most BUY_ORDER_MAX_OPEN rows). */
export async function myOrdersSummary(userId: Id): Promise<MyOrdersSummary> {
	const open = await MarketBuyOrderModel.find(
		{ status: "open", userId: toObjectId(userId) },
		{ price: 1, remaining: 1, status: 1 }
	)
		.limit(BUY_ORDER_MAX_OPEN * 2)
		.lean<{ price: number; remaining: number; status: string }[]>();
	return {
		held: open.reduce((sum, o) => sum + heldBy(o), 0),
		limit: BUY_ORDER_MAX_OPEN,
		open: open.length,
	};
}

/** Highest open buy order per item (the market list). */
export async function topOrderByItem(
	itemIds: ObjectId[]
): Promise<Map<string, number>> {
	if (itemIds.length === 0) {
		return new Map();
	}
	const rows = await MarketBuyOrderModel.aggregate<{
		_id: ObjectId;
		top: number;
	}>([
		{
			$match: {
				expiresAt: { $gt: new Date() },
				itemId: { $in: itemIds },
				status: "open",
			},
		},
		{ $group: { _id: "$itemId", top: { $max: "$price" } } },
	]);
	return new Map(rows.map((r) => [String(r._id), r.top]));
}
