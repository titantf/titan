// Supply Store: document shapes, the derived offer state and the DTOs.

import type {
	SupplyAdminOffer,
	SupplyAdminOrder,
	SupplyItemLine,
	SupplyOffer,
	SupplyOfferState,
	SupplyOrder,
	SupplyOrderStatus,
	SupplyPlayer,
} from "@hype/contracts/supply";
import type {
	SupplyLimitPeriod,
	SupplyRotation,
} from "@hype/contracts/supply-limits";
import { InventoryItemModel, ProfileModel, StoreItemModel } from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";

import { cleanItemName, type StoreItemLean } from "../items";
import type { ObjectId } from "../types";

export type Id = string | ObjectId;

export interface OfferLean {
	_id: ObjectId;
	/** Price struck through next to `price` (daily deals); null = none. */
	compareAtPrice?: number | null;
	createdAt?: Date | null;
	currency: "credits" | "gems";
	deliveryHours: number;
	endsAt?: Date | null;
	exclusive?: boolean | null;
	items: { itemId: ObjectId; quantity: number }[];
	/** "day": the per-player limit counts the orders of each UTC day. */
	limitPeriod?: SupplyLimitPeriod | null;
	perPlayerLimit?: number | null;
	pitch?: string | null;
	price: number;
	/** Which daily rotation shelf put it on sale; null = staff made it. */
	rotation?: SupplyRotation | null;
	soldOutAt?: Date | null;
	sort?: number | null;
	startsAt: Date;
	stockRemaining?: number | null;
	stockTotal?: number | null;
	title: string;
	valueItems?: boolean | null;
}

export interface OrderLine {
	image?: string | null;
	itemId: ObjectId;
	/** Its copies came out of the item's `shopLimit`. */
	limited?: boolean | null;
	name?: string | null;
	quality?: string | null;
	quantity: number;
	type?: string | null;
}

export interface OrderLean {
	_id: ObjectId;
	buyerId: ObjectId;
	cancelledAt?: Date | null;
	currency: "credits" | "gems";
	deliverAt: Date;
	deliveredAt?: Date | null;
	handledAt?: Date | null;
	handledById?: ObjectId | null;
	inventoryIds?: ObjectId[];
	items: OrderLine[];
	offerId: ObjectId;
	offFeed?: boolean | null;
	orderedAt: Date;
	price: number;
	purchaseId: ObjectId;
	reason?: string | null;
	recipientId: ObjectId;
	refundedAmount?: number | null;
	status: SupplyOrderStatus;
	stockTaken?: boolean | null;
	title?: string | null;
}

/** True when the offer sells a counted number of units. */
export const isLimited = (offer: Pick<OfferLean, "stockTotal">): boolean =>
	typeof offer.stockTotal === "number";

/** Staff ended the offer before it opened (#5320): it was never on sale. */
export const neverOpened = ({
	endsAt,
	startsAt,
}: Pick<OfferLean, "endsAt" | "startsAt">): boolean =>
	Boolean(endsAt) &&
	new Date(endsAt as Date).getTime() <= new Date(startsAt).getTime();

/**
 * Where an offer stands at `now`. The window is half open: on sale from
 * `startsAt` (inclusive) until `endsAt` (exclusive). Sold out wins over ended,
 * so a drop that sold through keeps saying so after its window closes.
 */
export function offerState(offer: OfferLean, now: Date): SupplyOfferState {
	if (neverOpened(offer)) {
		return "ended";
	}
	if (now.getTime() < new Date(offer.startsAt).getTime()) {
		return "scheduled";
	}
	if (isLimited(offer) && (offer.stockRemaining ?? 0) <= 0) {
		return "sold_out";
	}
	if (offer.endsAt && now.getTime() >= new Date(offer.endsAt).getTime()) {
		return "ended";
	}
	return "live";
}

/** What an offer needs to know of each item it sells. */
export const LINE_ITEM_FIELDS =
	"legacyId name quality image type function price sale saleEndsAt saleStartsAt plusOnly shopLimit limitSold";

/** Store item definitions of the lines of `offers`, by id. */
export async function loadLineItems(
	offers: Pick<OfferLean, "items">[]
): Promise<Map<string, StoreItemLean>> {
	const ids = [
		...new Set(offers.flatMap((o) => o.items.map((l) => String(l.itemId)))),
	];
	if (ids.length === 0) {
		return new Map();
	}
	const items = await StoreItemModel.find(
		{ _id: { $in: ids } },
		LINE_ITEM_FIELDS
	).lean<StoreItemLean[]>();
	return new Map(items.map((i) => [String(i._id), i]));
}

export const toLine = (
	item: StoreItemLean | undefined,
	line: { itemId: ObjectId; quantity: number }
): SupplyItemLine => ({
	id: String(line.itemId),
	image: item?.image ?? "",
	...(typeof item?.legacyId === "number" ? { legacyId: item.legacyId } : {}),
	name: item ? cleanItemName(item.name) : "Unknown item",
	quality: item?.quality ?? "Common",
	quantity: line.quantity,
	type: item?.type ?? "",
});

type Items = Map<string, StoreItemLean>;

/**
 * The state a player sees: also sold out when an item's own sale limit (#1811)
 * has too few copies left for one order.
 */
function stateFor(offer: OfferLean, items: Items, now: Date): SupplyOfferState {
	const state = offerState(offer, now);
	const short = offer.items.some(({ itemId, quantity }) => {
		const item = items.get(String(itemId));
		const limit = item?.shopLimit ?? 0;
		return limit > 0 && limit - (item?.limitSold ?? 0) < quantity;
	});
	return state === "live" && short ? "sold_out" : state;
}

const needsPlus = (offer: OfferLean, items: Items): boolean =>
	offer.items.some(({ itemId }) => items.get(String(itemId))?.plusOnly);

export function toOfferDto(
	offer: OfferLean,
	items: Map<string, StoreItemLean>,
	now: Date,
	bought: number
): SupplyOffer {
	return {
		bought,
		compareAtPrice: offer.compareAtPrice ?? null,
		currency: offer.currency,
		deliveryHours: offer.deliveryHours,
		endsAt: isoOrNull(offer.endsAt),
		exclusive: Boolean(offer.exclusive),
		id: String(offer._id),
		items: offer.items.map((l) => toLine(items.get(String(l.itemId)), l)),
		limitPeriod: offer.limitPeriod ?? "offer",
		perPlayerLimit: offer.perPlayerLimit ?? null,
		pitch: offer.pitch ?? "",
		...(needsPlus(offer, items) ? { plusOnly: true } : {}),
		price: offer.price,
		rotation: offer.rotation ?? null,
		soldOutAt: isoOrNull(offer.soldOutAt),
		sort: offer.sort ?? 0,
		startsAt: new Date(offer.startsAt).toISOString(),
		state: stateFor(offer, items, now),
		stock: isLimited(offer)
			? {
					remaining: Math.max(0, offer.stockRemaining ?? 0),
					total: offer.stockTotal ?? 0,
				}
			: null,
		title: offer.title,
	};
}

export const toAdminOfferDto = (
	offer: OfferLean,
	items: Map<string, StoreItemLean>,
	now: Date,
	sold: number
): SupplyAdminOffer => ({
	...toOfferDto(offer, items, now, 0),
	createdAt: new Date(offer.createdAt ?? offer.startsAt).toISOString(),
	sold,
	// The offer's own, as the staff list filters it.
	state: offerState(offer, now),
	valueItems: Boolean(offer.valueItems),
});

/* --------------------------------- orders --------------------------------- */

interface PlayerRow {
	avatar?: string | null;
	name?: string | null;
	steamId: string;
	userId: ObjectId;
}

/** Player cards (name, avatar, Steam ID) by user id. */
export async function loadPlayers(
	userIds: Id[]
): Promise<Map<string, SupplyPlayer>> {
	const ids = [...new Set(userIds.map(String))];
	if (ids.length === 0) {
		return new Map();
	}
	const rows = await ProfileModel.find(
		{ userId: { $in: ids } },
		"userId steamId name avatar"
	).lean<PlayerRow[]>();
	return new Map(
		rows.map((p) => [
			String(p.userId),
			{
				avatar: p.avatar ?? "",
				id: String(p.userId),
				name: p.name ?? "",
				steamId: p.steamId,
			},
		])
	);
}

const unknownPlayer = (id: Id): SupplyPlayer => ({
	avatar: "",
	id: String(id),
	name: "Unknown player",
	steamId: "",
});

const isGift = (order: OrderLean): boolean =>
	String(order.recipientId) !== String(order.buyerId);

/** The copies each order brought its buyer and the buyer still has, by order. */
async function loadGot(
	orders: OrderLean[]
): Promise<Map<string, SupplyOrder["got"]>> {
	const arrived = orders.filter((o) => o.status === "delivered" && !isGift(o));
	const ids = arrived.flatMap((o) => o.inventoryIds ?? []);
	if (ids.length === 0) {
		return new Map();
	}
	const rows = await InventoryItemModel.find(
		{ _id: { $in: ids } },
		{ itemId: 1, userId: 1 }
	).lean();
	const copies = new Map(rows.map((row) => [String(row._id), row]));
	return new Map(
		arrived.map((o) => [
			String(o._id),
			(o.inventoryIds ?? []).flatMap((id) => {
				const copy = copies.get(String(id));
				return copy && String(copy.userId) === String(o.buyerId)
					? [{ copyId: String(id), itemId: String(copy.itemId) }]
					: [];
			}),
		])
	);
}

export function toOrderDto(
	order: OrderLean,
	players: Map<string, SupplyPlayer>,
	got: SupplyOrder["got"] = []
): SupplyOrder {
	const closedAt =
		order.status === "cancelled"
			? (order.cancelledAt ?? order.handledAt)
			: order.handledAt;
	return {
		cancellable: order.status === "queued",
		closedAt:
			order.status === "queued" || order.status === "delivered"
				? null
				: isoOrNull(closedAt),
		currency: order.currency,
		deliverAt: new Date(order.deliverAt).toISOString(),
		deliveredAt: isoOrNull(order.deliveredAt),
		got,
		id: String(order._id),
		items: order.items.map((l) => ({
			id: String(l.itemId),
			image: l.image ?? "",
			name: l.name ?? "",
			quality: l.quality ?? "Common",
			quantity: l.quantity,
			type: l.type ?? "",
		})),
		offerId: String(order.offerId),
		orderedAt: new Date(order.orderedAt).toISOString(),
		price: order.price,
		recipient: isGift(order)
			? (players.get(String(order.recipientId)) ??
				unknownPlayer(order.recipientId))
			: null,
		status: order.status,
		title: order.title ?? "",
	};
}

export const toAdminOrderDto = (
	order: OrderLean,
	players: Map<string, SupplyPlayer>
): SupplyAdminOrder => ({
	...toOrderDto(order, players),
	buyer: players.get(String(order.buyerId)) ?? unknownPlayer(order.buyerId),
	handledAt: isoOrNull(order.handledAt),
	reason: order.reason ?? "",
});

/**
 * The buyer's own orders, with the player cards and the arrived copies they
 * need, in one lookup each. Staff lists leave the copies out.
 */
export async function serializeOrders(
	orders: OrderLean[]
): Promise<SupplyOrder[]> {
	const [players, got] = await Promise.all([
		loadPlayers(orders.filter(isGift).map((o) => o.recipientId)),
		loadGot(orders),
	]);
	return orders.map((o) => toOrderDto(o, players, got.get(String(o._id))));
}

export async function serializeAdminOrders(
	orders: OrderLean[]
): Promise<SupplyAdminOrder[]> {
	const players = await loadPlayers(
		orders.flatMap((o) => [o.buyerId, o.recipientId])
	);
	return orders.map((o) => toAdminOrderDto(o, players));
}
