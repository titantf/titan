// Supply Store: what a player sees on /supply (offers on sale, opening soon
// or just closed) and their deliveries on the way.
import type { SupplyPage } from "@hype/contracts/supply";
import { SUPPLY_LINGER_MS, SUPPLY_PREVIEW_MS } from "@hype/contracts/supply";
import {
	SupplyBuyerCountModel,
	SupplyOfferModel,
	SupplyOrderModel,
} from "@hype/db";

import { CommerceError } from "../errors";
import { sortBy } from "../sort";
import type { Id, OfferLean } from "./dto";
import { loadLineItems, toOfferDto } from "./dto";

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

/** Orders the viewer holds per offer (the per-player limit's counter). */
async function boughtCounts(
	userId: Id,
	offerIds: Id[]
): Promise<Map<string, number>> {
	if (offerIds.length === 0) {
		return new Map();
	}
	const rows = await SupplyBuyerCountModel.find(
		{ offerId: { $in: offerIds }, userId },
		"offerId count"
	).lean<{ count: number; offerId: Id }[]>();
	return new Map(rows.map((r) => [String(r.offerId), r.count]));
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
	const offers = await SupplyOfferModel.find(
		limitedOnly ? limitedFilter(now) : visibleFilter(now)
	)
		.sort(sortBy(["sort", 1], ["startsAt", 1], ["_id", 1]))
		.limit(limitedOnly ? SHELF_OFFERS : PAGE_OFFERS)
		.lean<OfferLean[]>();
	const [items, bought, waiting] = await Promise.all([
		loadLineItems(offers),
		viewerId
			? boughtCounts(
					viewerId,
					offers.map((o) => o._id)
				)
			: new Map<string, number>(),
		viewerId ? waitingOf(viewerId) : null,
	]);
	return {
		now: now.toISOString(),
		offers: offers.map((o) =>
			toOfferDto(o, items, now, bought.get(String(o._id)) ?? 0)
		),
		waiting,
	};
}
