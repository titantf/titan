// Supply Store: what a player sees on /supply (offers on sale, opening soon
// or just closed) and their deliveries on the way.
import {
	SUPPLY_LINGER_MS,
	SUPPLY_PREVIEW_MS,
	type SupplyPage,
} from "@hype/contracts/supply";
import {
	StoreItemModel,
	SupplyBuyerCountModel,
	SupplyOfferModel,
	SupplyOrderModel,
} from "@hype/db";
import { Types } from "mongoose";

import { dayKey } from "../daily-sales-pick";
import { CommerceError } from "../errors";
import type { StoreItemLean } from "../items";
import { isOnSaleNow } from "../sale-window";
import { sortBy } from "../sort";
import type { FacetStage } from "../types";
import { rotationInfo } from "./daily-drop-settings";
import {
	type Id,
	LINE_ITEM_FIELDS,
	neverOpened,
	type OfferLean,
	toOfferDto,
} from "./dto";

const OBJECT_ID = /^[a-f0-9]{24}$/iu;
/** Offers on one page (a shop front, not a catalogue). */
const PAGE_OFFERS = 60;

export const offerNotFound = () =>
	new CommerceError(404, "OFFER_NOT_FOUND", "This offer does not exist");

export async function loadOffer(offerId: string): Promise<OfferLean> {
	if (!OBJECT_ID.test(offerId)) {
		throw offerNotFound();
	}
	const offer = await SupplyOfferModel.findById(offerId).lean<OfferLean>();
	if (!offer) {
		throw offerNotFound();
	}
	return offer;
}

/**
 * Offers a player may see at `now`: on sale, opening within the preview
 * window, or sold out / ended less than a day ago.
 */
export function visibleFilter(now: Date): Record<string, unknown> {
	const lingerFrom = new Date(now.getTime() - SUPPLY_LINGER_MS);
	return {
		$and: [
			{ $or: [{ endsAt: null }, { endsAt: { $gt: lingerFrom } }] },
			{ $or: [{ soldOutAt: null }, { soldOutAt: { $gt: lingerFrom } }] },
		],
		startsAt: { $lte: new Date(now.getTime() + SUPPLY_PREVIEW_MS) },
	};
}

/**
 * The limited offers a player can buy right now (the "Limited" shelf of the
 * Marketplace): on sale, with a counted stock that has units left, an end
 * time, or the exclusive flag.
 */
export function limitedFilter(now: Date): Record<string, unknown> {
	return {
		$and: [
			{ $or: [{ endsAt: null }, { endsAt: { $gt: now } }] },
			{ $or: [{ stockTotal: null }, { stockRemaining: { $gte: 1 } }] },
			{
				$or: [
					{ stockTotal: { $ne: null } },
					{ endsAt: { $ne: null } },
					{ exclusive: true },
				],
			},
		],
		startsAt: { $lte: now },
	};
}
/** Offers on the Marketplace shelf. */
const SHELF_OFFERS = 12;

interface CountRow {
	count: number;
	day?: string | null;
}

/** An offer with the items it sells and the viewer's own orders of it. */
type ShownOffer = OfferLean & { bought?: CountRow[]; sold: StoreItemLean[] };

const itemsSold: FacetStage = {
	$lookup: {
		as: "sold",
		foreignField: "_id",
		from: StoreItemModel.collection.collectionName,
		localField: "items.itemId",
		pipeline: [
			{
				$project: Object.fromEntries(
					LINE_ITEM_FIELDS.split(" ").map((field) => [field, 1 as const])
				),
			},
		],
	},
};

const ordersOf = (viewerId: Id): FacetStage => ({
	$lookup: {
		as: "bought",
		foreignField: "offerId",
		from: SupplyBuyerCountModel.collection.collectionName,
		localField: "_id",
		pipeline: [
			{ $match: { userId: new Types.ObjectId(String(viewerId)) } },
			{ $project: { count: 1, day: 1 } },
		],
	},
});

/**
 * The offers of `filter` in the order of the page. Their items and the
 * viewer's orders come along in the same trip to the database (#1459).
 */
const readOffers = (
	filter: Record<string, unknown>,
	limit: number,
	viewerId: Id | null
): Promise<ShownOffer[]> =>
	SupplyOfferModel.aggregate<ShownOffer>([
		{ $match: filter },
		{ $sort: sortBy(["sort", 1], ["startsAt", 1], ["_id", 1]) },
		{ $limit: limit },
		itemsSold,
		...(viewerId ? [ordersOf(viewerId)] : []),
	]).exec();

/**
 * Orders the viewer holds of an offer (the per-player limit's counter). With a
 * daily limit only today's orders count: a row of another day reads as 0.
 */
function boughtOf({ bought, limitPeriod }: ShownOffer, now: Date): number {
	const row = bought?.[0];
	if (!row || (limitPeriod === "day" && row.day !== dayKey(now))) {
		return 0;
	}
	return row.count;
}

/** The buyer's orders on the way and when the next one arrives. */
export async function waitingOf(userId: Id) {
	const filter = { buyerId: userId, status: "queued" as const };
	const [count, next] = await Promise.all([
		SupplyOrderModel.countDocuments(filter),
		SupplyOrderModel.findOne(filter, "deliverAt")
			.sort(sortBy(["deliverAt", 1]))
			.lean<{ deliverAt: Date }>(),
	]);
	return {
		count,
		nextDeliverAt: next ? new Date(next.deliverAt).toISOString() : null,
	};
}

/**
 * GET /commerce/supply. `viewerId` null = signed out. `limitedOnly` is the
 * Marketplace shelf: only limited offers that can be bought right now.
 */
export async function supplyPage(
	viewerId: Id | null,
	now = new Date(),
	{ limitedOnly = false }: { limitedOnly?: boolean } = {}
): Promise<SupplyPage> {
	const [found, waiting, rotation] = await Promise.all([
		readOffers(
			limitedOnly ? limitedFilter(now) : visibleFilter(now),
			limitedOnly ? SHELF_OFFERS : PAGE_OFFERS,
			viewerId
		),
		viewerId ? waitingOf(viewerId) : null,
		rotationInfo(now),
	]);
	const offers = found.filter((offer) => !neverOpened(offer));
	const items = new Map(
		offers.flatMap(({ sold }) => sold.map((item) => [String(item._id), item]))
	);
	// An item outside its sale window (#312) cannot be ordered here either.
	const open = offers.filter((offer) =>
		offer.items.every(({ itemId }) => {
			const item = items.get(String(itemId));
			return !item || isOnSaleNow(item, now.getTime());
		})
	);
	return {
		now: now.toISOString(),
		offers: open
			.map((o) => toOfferDto(o, items, now, boughtOf(o, now)))
			.filter(({ state }) => !limitedOnly || state === "live"),
		rotation,
		waiting,
	};
}
