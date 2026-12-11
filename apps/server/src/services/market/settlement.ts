// Paying a seller and recording a sale. Every Marketplace sale (a listing
// bought, a listing traded for items, a buy order filled) ends here, inside
// the transaction of the sale.
import {
	MARKET_FEE_BPS,
	OUTLIER_MEDIAN_PERCENT,
	WASH_PAIR_WINDOW_DAYS,
} from "@hype/contracts/market-exchange-limits";
import type { MarketSaleSource } from "@hype/db";
import { MarketSaleModel } from "@hype/db";
import type { WalletRef } from "@hype/db/lib/wallet";
import { credit } from "@hype/db/lib/wallet";

import { clearCache } from "../stats/cache";
import type { Id, Session } from "./common";
import { toObjectId } from "./common";
import { DAY_MS, median } from "./price-math";

/**
 * What a seller receives for a sale at `price` (cents) and the fee kept from
 * it. The fee rate is the one constant `MARKET_FEE_BPS` (0: no fee). A fee
 * above 0 would stay with the house: it is simply not paid out.
 */
export function sellerProceeds(price: number): { fee: number; net: number } {
	const fee = Math.floor((price * MARKET_FEE_BPS) / 10_000);
	return { fee, net: price - fee };
}

/**
 * The one place a seller is paid. The buyer's credits have already left
 * their balance in the same transaction (the debit of a listing buy, or the
 * escrow taken when a buy order was placed).
 */
export async function paySeller(
	sellerId: Id,
	price: number,
	options: {
		meta?: Record<string, unknown>;
		reason: string;
		ref: WalletRef;
		session: Session;
	}
): Promise<{ fee: number; net: number }> {
	const { fee, net } = sellerProceeds(price);
	if (net > 0) {
		await credit(sellerId, "credits", net, {
			meta: fee > 0 ? { ...options.meta, fee } : options.meta,
			reason: options.reason,
			ref: options.ref,
			session: options.session,
		});
	}
	return { fee, net };
}

export interface SaleInput {
	approximate?: boolean;
	buyerId: Id;
	buyOrderId?: Id;
	/** Credits paid on top of the items of an item trade, in cents. */
	extraCredits?: number;
	fee?: number;
	itemId: Id;
	listingId?: Id;
	/** Credits paid for the item, in cents. 0 for an item trade. */
	price: number;
	sellerId: Id;
	soldAt: Date;
	source: MarketSaleSource;
}

/** Counted sales of the last 30 days the outlier check looks at (newest). */
const OUTLIER_SAMPLE = 500;

/**
 * Wash-trade guard: why a sale does not count toward medians and the chart.
 * "repeat_pair": the same two accounts already traded with each other (in
 * either direction, any item) in the 7 days before. "outlier": the price is
 * under 1% of the item's 30-day median. The sale itself is real and stays in
 * the ledger; only the price figures leave it out.
 */
export async function exclusionFor(
	input: Pick<
		SaleInput,
		"buyerId" | "itemId" | "price" | "sellerId" | "soldAt"
	>,
	session: Session
): Promise<"repeat_pair" | "outlier" | undefined> {
	if (input.price <= 0) {
		return;
	}
	const buyerId = toObjectId(input.buyerId);
	const sellerId = toObjectId(input.sellerId);
	const at = input.soldAt.getTime();
	const repeat = await MarketSaleModel.findOne(
		{
			$or: [
				{ buyerId, sellerId },
				{ buyerId: sellerId, sellerId: buyerId },
			],
			soldAt: { $gte: new Date(at - WASH_PAIR_WINDOW_DAYS * DAY_MS) },
		},
		{ _id: 1 },
		{ session }
	).lean();
	if (repeat) {
		return "repeat_pair";
	}
	const month = await MarketSaleModel.find(
		{
			excluded: null,
			itemId: toObjectId(input.itemId),
			price: { $gt: 0 },
			soldAt: { $gte: new Date(at - 30 * DAY_MS) },
		},
		{ _id: 0, price: 1 },
		{ session }
	)
		.sort({ soldAt: -1, _id: -1 })
		.limit(OUTLIER_SAMPLE)
		.lean<{ price: number }[]>();
	const usual = median(month.map((s) => s.price));
	return usual !== null && input.price * 100 < usual * OUTLIER_MEDIAN_PERCENT
		? "outlier"
		: undefined;
}

/**
 * Append the sale row, once, inside the transaction of the sale (unique per
 * listing: a second insert aborts the transaction). The row is never edited.
 */
export async function recordSale(
	input: SaleInput,
	session: Session
): Promise<string> {
	const excluded = await exclusionFor(input, session);
	const [sale] = await MarketSaleModel.create(
		[excluded ? { ...input, excluded } : input],
		{ session }
	);
	return String(sale?._id);
}

const itemCacheKey = (itemId: Id) => `market:item:${String(itemId)}:`;

/** Cache key of one read of one item (`summary`, `history:7d`, `sales`, `book`). */
export const itemCache = (itemId: Id, part: string) =>
	`${itemCacheKey(itemId)}${part}`;

/**
 * Drop the cached overview and the cached reads of one item (every item when
 * `itemId` is unknown).
 */
export function clearItemCaches(itemId: Id | null | undefined): void {
	clearCache(itemId ? itemCacheKey(itemId) : "market:item:");
	clearCache("market:overview");
}

/** Drop the cached reads of an item once a write that changes them settles. */
export function afterItemWrite<T>(
	write: Promise<T>,
	itemIdOf: (result: T | null) => Id | null | undefined
): Promise<T> {
	let result: T | null = null;
	return write
		.then((value) => {
			result = value;
			return value;
		})
		.finally(() => clearItemCaches(itemIdOf(result)));
}
