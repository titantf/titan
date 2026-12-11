// Supply Store: the checks and guarded writes a buy makes before the buyer
// is charged: is the offer on sale at the confirmed price, is a unit of
// counted stock left, is the buyer under the per-player limit.
import type { SupplyBuyRequest } from "@hype/contracts/supply";
import { SupplyBuyerCountModel, SupplyOfferModel } from "@hype/db";

import { CommerceError, isDuplicateKey } from "../errors";
import type { StoreItemLean } from "../items";
import type { PurchaseLine } from "../purchase";
import type { ClientSession } from "../types";
import type { Id, OfferLean } from "./dto";
import { isLimited, offerState } from "./dto";
import { offerNotFound } from "./offers";

export type Expected = Pick<SupplyBuyRequest, "currency" | "price">;

const priceText = (currency: string, price: number) =>
	currency === "gems"
		? `${price.toLocaleString("en-US")} gems`
		: `$${(price / 100).toFixed(2)}`;

const unavailable = () =>
	new CommerceError(
		409,
		"OFFER_UNAVAILABLE",
		"This offer cannot be ordered right now"
	);

/** Why `offer` cannot be bought as `expected` at `now`, or null when it can. */
export function saleRefusal(
	offer: OfferLean,
	expected: Expected,
	now: Date
): CommerceError | null {
	const state = offerState(offer, now);
	if (state === "scheduled") {
		return new CommerceError(
			409,
			"NOT_ON_SALE_YET",
			"This offer is not on sale yet"
		);
	}
	if (state === "sold_out") {
		return new CommerceError(409, "SOLD_OUT", "This offer is sold out");
	}
	if (state === "ended") {
		return new CommerceError(409, "SALE_ENDED", "This offer has ended");
	}
	if (offer.currency !== expected.currency || offer.price !== expected.price) {
		return new CommerceError(
			409,
			"PRICE_CHANGED",
			`The price changed to ${priceText(offer.currency, offer.price)}. Nothing was charged.`,
			{ details: { currency: offer.currency, price: offer.price } }
		);
	}
	return null;
}

/** One purchase line per unit; the unit prices add up to the offer's price. */
export function purchaseLines(
	offer: OfferLean,
	items: Map<string, StoreItemLean>
): PurchaseLine[] {
	const units: StoreItemLean[] = [];
	for (const line of offer.items) {
		const item = items.get(String(line.itemId));
		if (!item) {
			throw unavailable();
		}
		for (let n = 0; n < line.quantity; n += 1) {
			units.push(item);
		}
	}
	if (units.length === 0) {
		throw unavailable();
	}
	const base = Math.floor(offer.price / units.length);
	const extra = offer.price - base * units.length;
	return units.map((item, i) => ({ item, price: i < extra ? base + 1 : base }));
}

/**
 * The buyer's counter row for the offer, created before (and outside) the
 * buying transaction so the transaction only ever updates an existing row.
 */
export async function ensureBuyerCount(userId: Id, offerId: Id): Promise<void> {
	try {
		await SupplyBuyerCountModel.updateOne(
			{ offerId, userId },
			{ $setOnInsert: { count: 0 } },
			{ upsert: true }
		);
	} catch (error) {
		if (!isDuplicateKey(error)) {
			throw error;
		}
	}
}

/**
 * Confirm inside the transaction that the offer is on sale at the confirmed
 * price and, when its stock is counted, take one unit: the update only
 * matches while `stockRemaining >= 1`, so the stock never goes below zero.
 * Returns whether a unit was taken.
 */
export async function takeUnit(
	offer: OfferLean,
	expected: Expected,
	now: Date,
	session: ClientSession
): Promise<boolean> {
	const onSale = {
		$or: [{ endsAt: null }, { endsAt: { $gt: now } }],
		_id: offer._id,
		currency: expected.currency,
		price: expected.price,
		startsAt: { $lte: now },
	};
	const refuse = async () => {
		const current = await SupplyOfferModel.findById(offer._id, null, {
			session,
		}).lean<OfferLean>();
		if (!current) {
			return offerNotFound();
		}
		return saleRefusal(current, expected, now) ?? unavailable();
	};
	if (!isLimited(offer)) {
		const open = await SupplyOfferModel.findOne(
			{ ...onSale, stockTotal: null },
			"_id",
			{ session }
		).lean();
		if (!open) {
			throw await refuse();
		}
		return false;
	}
	const taken = await SupplyOfferModel.findOneAndUpdate(
		{ ...onSale, stockRemaining: { $gte: 1 }, stockTotal: { $ne: null } },
		{ $inc: { stockRemaining: -1 } },
		{ returnDocument: "after", session }
	).lean<OfferLean>();
	if (!taken) {
		throw await refuse();
	}
	if ((taken.stockRemaining ?? 0) <= 0) {
		await SupplyOfferModel.updateOne(
			{ _id: offer._id },
			{ $set: { soldOutAt: now } },
			{ session }
		);
	}
	return true;
}

/**
 * Take one slot of the per-player limit, or just count the order when the
 * offer has no limit. Two buys of one player write the same counter row, so
 * they cannot both pass the limit.
 */
export async function takeAllowance(
	userId: Id,
	offer: OfferLean,
	session: ClientSession
): Promise<void> {
	const limit = offer.perPlayerLimit ?? null;
	const res = await SupplyBuyerCountModel.updateOne(
		{
			offerId: offer._id,
			userId,
			...(limit === null ? {} : { count: { $lt: limit } }),
		},
		{ $inc: { count: 1 } },
		{ session }
	);
	if (res.matchedCount > 0) {
		return;
	}
	if (limit === null) {
		throw new Error("supply buyer counter row is missing");
	}
	throw new CommerceError(
		409,
		"LIMIT_REACHED",
		`You can hold ${limit} ${limit === 1 ? "order" : "orders"} of this offer`,
		{ details: { limit } }
	);
}
