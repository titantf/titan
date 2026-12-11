// Supply Store staff table of offers, by derived state.
import type {
	SupplyAdminOffer,
	SupplyOfferState,
} from "@hype/contracts/supply";
import { SupplyOfferModel, SupplyOrderModel } from "@hype/db";
import type { PageParams } from "@hype/db/lib/pagination";
import { pageResult } from "@hype/db/lib/pagination";

import { sortBy } from "../sort";
import type { Id, OfferLean } from "./dto";
import { loadLineItems, toAdminOfferDto } from "./dto";

/** Statuses in which an order holds a unit of its offer. */
const HOLDING = ["queued", "delivered", "failed"];

/** Orders holding a unit, per offer (`offerIds` are ObjectIds). */
async function soldCounts(offerIds: Id[]): Promise<Map<string, number>> {
	if (offerIds.length === 0) {
		return new Map();
	}
	const rows = await SupplyOrderModel.aggregate<{ _id: Id; n: number }>([
		{ $match: { offerId: { $in: offerIds }, status: { $in: HOLDING } } },
		{ $group: { _id: "$offerId", n: { $sum: 1 } } },
	]);
	return new Map(rows.map((r) => [String(r._id), r.n]));
}

/** One offer as the staff table shows it. */
export async function adminOfferDto(
	offer: OfferLean,
	now: Date
): Promise<SupplyAdminOffer> {
	const [items, sold] = await Promise.all([
		loadLineItems([offer]),
		soldCounts([offer._id]),
	]);
	return toAdminOfferDto(offer, items, now, sold.get(String(offer._id)) ?? 0);
}

const soldOut = { stockRemaining: { $lte: 0 }, stockTotal: { $ne: null } };
const hasStock = {
	$or: [{ stockTotal: null }, { stockRemaining: { $gte: 1 } }],
};

/** Mongo filter of one derived state (the same rules as `offerState`). */
export function stateFilter(
	state: SupplyOfferState,
	now: Date
): Record<string, unknown> {
	if (state === "scheduled") {
		return { startsAt: { $gt: now } };
	}
	if (state === "sold_out") {
		return { ...soldOut, startsAt: { $lte: now } };
	}
	if (state === "ended") {
		return { ...hasStock, endsAt: { $lte: now }, startsAt: { $lte: now } };
	}
	return {
		$and: [hasStock, { $or: [{ endsAt: null }, { endsAt: { $gt: now } }] }],
		startsAt: { $lte: now },
	};
}

/** GET /commerce/admin/supply/offers */
export async function listAdminOffers(
	query: PageParams & { state?: SupplyOfferState },
	now = new Date()
) {
	const filter = query.state ? stateFilter(query.state, now) : {};
	const [offers, total] = await Promise.all([
		SupplyOfferModel.find(filter)
			.sort(sortBy(["startsAt", -1], ["_id", -1]))
			.skip(query.skip)
			.limit(query.limit)
			.lean<OfferLean[]>(),
		SupplyOfferModel.countDocuments(filter),
	]);
	const [items, sold] = await Promise.all([
		loadLineItems(offers),
		soldCounts(offers.map((o) => o._id)),
	]);
	return pageResult(
		offers.map((o) =>
			toAdminOfferDto(o, items, now, sold.get(String(o._id)) ?? 0)
		),
		total,
		query
	);
}
