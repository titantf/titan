// Supply Store: what a player sees on /supply (offers on sale, opening soon
// or just closed) and their deliveries on the way.
import {
	SUPPLY_LINGER_MS,
	SUPPLY_PREVIEW_MS,
	type SupplyPage,
} from "@hype/contracts/supply";
import {
	SupplyBuyerCountModel,
	SupplyOfferModel,
	SupplyOrderModel,
} from "@hype/db";

import { dayKey } from "../daily-sales-pick";
import { CommerceError } from "../errors";
import { isOnSaleNow } from "../sale-window";
import { sortBy } from "../sort";
import { rotationInfo } from "./daily-drop-settings";
import {
	type Id,
	loadLineItems,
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

/**
 * Orders the viewer holds per offer (the per-player limit's counter). For an
 * offer with a daily limit only today's orders count: a row of another day
 * reads as 0.
 */
async function boughtCounts(
	userId: Id,
	offers: OfferLean[],
	now: Date
): Promise<Map<string, number>> {
	if (offers.length === 0) {
		return new Map();
	}
	const daily = new Set(
		offers.filter((o) => o.limitPeriod === "day").map((o) => String(o._id))
	);
	const today = dayKey(now);
	const rows = await SupplyBuyerCountModel.find(
		{ offerId: { $in: offers.map((o) => o._id) }, userId },
		"offerId count day"
	).lean<{ count: number; day?: string | null; offerId: Id }[]>();
	return new Map(
		rows.map((r) => [
			String(r.offerId),
			daily.has(String(r.offerId)) && r.day !== today ? 0 : r.count,
		])
	);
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
	const found = await SupplyOfferModel.find(
		limitedOnly ? limitedFilter(now) : visibleFilter(now)
	)
		.sort(sortBy(["sort", 1], ["startsAt", 1], ["_id", 1]))
		.limit(limitedOnly ? SHELF_OFFERS : PAGE_OFFERS)
		.lean<OfferLean[]>();
	const offers = found.filter((offer) => !neverOpened(offer));
	const [items, bought, waiting, rotation] = await Promise.all([
		loadLineItems(offers),
		viewerId ? boughtCounts(viewerId, offers, now) : new Map<string, number>(),
		viewerId ? waitingOf(viewerId) : null,
		rotationInfo(now),
	]);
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
			.map((o) => toOfferDto(o, items, now, bought.get(String(o._id)) ?? 0))
			.filter(({ state }) => !limitedOnly || state === "live"),
		rotation,
		waiting,
	};
}
