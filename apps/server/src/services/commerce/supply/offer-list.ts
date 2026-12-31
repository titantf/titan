// Supply Store staff table of offers, by derived state, searchable by title,
// sale start newest or oldest first, or by title.
import type {
	SupplyAdminOffer,
	SupplyOfferSort,
	SupplyOfferState,
} from "@hype/contracts/supply";
import { SupplyOfferModel, SupplyOrderModel } from "@hype/db";
import { type PageParams, pageResult } from "@hype/db/lib/pagination";

import { searchWords } from "../../core/list-search";
import { findRowsPage } from "../../core/list-search-rows";
import { sortBy } from "../sort";
import { type Id, loadLineItems, type OfferLean, toAdminOfferDto } from "./dto";

/** Statuses in which an order holds a unit of its offer. */
const HOLDING = ["queued", "delivered", "failed"];

/** Orders holding a unit, per offer (`offerIds` are ObjectIds). */
export async function soldCounts(offerIds: Id[]): Promise<Map<string, number>> {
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
	// Ended before it opened (`neverOpened`): over, whatever its start says.
	if (state === "scheduled") {
		return {
			$or: [{ endsAt: null }, { endsAt: { $gt: now } }],
			startsAt: { $gt: now },
		};
	}
	if (state === "sold_out") {
		return { ...soldOut, startsAt: { $lte: now } };
	}
	if (state === "ended") {
		return { ...hasStock, endsAt: { $lte: now, $ne: null } };
	}
	return {
		$and: [hasStock, { $or: [{ endsAt: null }, { endsAt: { $gt: now } }] }],
		startsAt: { $lte: now },
	};
}

/** Sort of the staff table: sale start newest first unless asked otherwise. */
const OFFER_ORDER: Record<SupplyOfferSort, Record<string, 1 | -1>> = {
	newest: sortBy(["startsAt", -1], ["_id", -1]),
	oldest: sortBy(["startsAt", 1], ["_id", 1]),
	title: sortBy(["title", 1], ["_id", 1]),
};

/** GET /commerce/admin/supply/offers (`q`: every word in the title). */
export async function listAdminOffers(
	query: PageParams & {
		q?: string | undefined;
		sort?: SupplyOfferSort | undefined;
		state?: SupplyOfferState | undefined;
	},
	now = new Date()
) {
	const filter = query.state ? stateFilter(query.state, now) : {};
	const [offers, total] = await findRowsPage<OfferLean>(
		SupplyOfferModel,
		filter,
		searchWords(query.q),
		{ fields: ["title"] },
		{
			limit: query.limit,
			skip: query.skip,
			sort: OFFER_ORDER[query.sort ?? "newest"],
		}
	);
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
