// The prices the Outpost shows beside TF2 items (#1375). Metal has its own
// value; every other item, keys too (#6572), its row in tf2_item_prices, which
// only the tf2-item-prices job fills (./refresh.ts). Without a fresh row a key
// counts at the shop's price. A page view never waits
// for backpack.tf: it reads the rows there are and puts the items without one
// in line. No price known means no price, never a guess.

import type { ItemPrice } from "@hype/contracts/tf2-trading/item-price";
import type { ItemSpec } from "@hype/contracts/tf2-trading/item-spec";
import type { OwnedItem } from "@hype/contracts/tf2-trading/items";
import { SCRAP_PER_REFINED } from "@hype/contracts/tf2-trading/price";
import { type Tf2ItemPriceDoc, Tf2ItemPriceModel } from "@hype/db";

import { ENV } from "../../../env.server";
import { BUY_GEMS_PER_REFINED } from "../../commerce/constants";
import { getStock } from "../../commerce/exchange";
import { cached } from "../../stats/cache";
import { tradingDeps } from "../trading/live-deps";
import {
	asCurrentKey,
	type PriceCatalog,
	type PriceTarget,
	priceTarget,
} from "./price-query";
import { type SaleFields, saleScrapOf } from "./sale-price";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const KEY_RATE_TTL_MS = MINUTE_MS;
/** An item no page showed for this long is forgotten. */
const KEEP_MS = 14 * DAY_MS;
/** A row in use is moved on at most this often. */
const RENEW_AFTER_MS = 12 * HOUR_MS;
/** A price nobody could refresh for this long is not shown any more. */
export const PRICE_MAX_AGE_MS = 3 * DAY_MS;
/** New items one page view may put in line; the next view adds more. */
const MAX_QUEUED = 300;

/** Items on trades are priced before items only seen in a backpack. */
export const PRICE_PRIORITY = { backpack: 1, trade: 0 } as const;
type PricePriority = (typeof PRICE_PRIORITY)[keyof typeof PRICE_PRIORITY];

export const KEY = 5021;
const A_KEY: ItemSpec = { defindex: KEY };
/** Metal by definition index, in scrap. */
const METAL_SCRAP: ReadonlyMap<number, number> = new Map([
	[5000, 1],
	[5001, 3],
	[5002, SCRAP_PER_REFINED],
]);

/** The price of an item, or undefined when nobody knows one. */
export type PriceOf = (item: ItemSpec) => ItemPrice | undefined;

/** For when no price can be known. */
export const noPrices: PriceOf = () => undefined;

/**
 * The scrap one key is worth at the shop's prices; null while the shop has no
 * price for keys or refined metal.
 */
export function keyScrap(): Promise<number | null> {
	return cached("tf2:key-scrap", KEY_RATE_TTL_MS, async () => {
		const { key, refined } = await getStock();
		if (key.priceCents <= 0 || refined.priceCents <= 0) {
			return null;
		}
		return Math.max(
			1,
			Math.round((key.priceCents / refined.priceCents) * SCRAP_PER_REFINED)
		);
	});
}

/** A key's market price as the whole number that prices are measured in. */
export const wholeScrap = (scrap: number): number =>
	Math.max(1, Math.round(scrap));

/** Gems for a value in scrap, at the gems the shop pays for refined metal. */
export const scrapToGems = (scrap: number): number =>
	Math.round((scrap * BUY_GEMS_PER_REFINED) / SCRAP_PER_REFINED);

/**
 * What a key or a piece of metal is worth; undefined for any other item.
 * `market` is the key's price on backpack.tf that `scrapPerKey` came from;
 * without one it is the shop's.
 */
export function currencyPrice(
	defindex: number,
	scrapPerKey: number,
	market?: ItemPrice
): ItemPrice | undefined {
	const scrap = defindex === KEY ? scrapPerKey : METAL_SCRAP.get(defindex);
	if (scrap === undefined) {
		return;
	}
	const isKey = defindex === KEY;
	return {
		gems: scrapToGems(scrap),
		keyScrap: scrapPerKey,
		listings: 0,
		scrap,
		source: isKey ? "shop" : "metal",
		...(isKey && market
			? { listings: market.listings, updatedAt: market.updatedAt }
			: {}),
	};
}

type PriceRow = Pick<
	Tf2ItemPriceDoc,
	"expiresAt" | "fetchedAt" | "key" | "listings" | "priority" | "scrap"
> &
	Partial<SaleFields>;

function rowPrice(
	row: PriceRow | undefined,
	scrapPerKey: number,
	now: number
): ItemPrice | undefined {
	if (
		!(row?.scrap && row.fetchedAt) ||
		now - row.fetchedAt.getTime() > PRICE_MAX_AGE_MS
	) {
		return;
	}
	return {
		gems: scrapToGems(row.scrap),
		keyScrap: scrapPerKey,
		listings: row.listings,
		scrap: row.scrap,
		source: "listings",
		updatedAt: row.fetchedAt.toISOString(),
	};
}

/** Puts new items in line and keeps the rows of shown items. */
async function queue(
	targets: ReadonlyMap<string, PriceTarget>,
	rows: ReadonlyMap<string, PriceRow>,
	priority: PricePriority,
	now: number
): Promise<void> {
	const expiresAt = new Date(now + KEEP_MS);
	const renewBefore = now + KEEP_MS - RENEW_AFTER_MS;
	const due = [...targets.values()].filter(({ key }) => {
		const row = rows.get(key);
		return (
			!row || row.priority > priority || row.expiresAt.getTime() < renewBefore
		);
	});
	if (due.length === 0) {
		return;
	}
	await Tf2ItemPriceModel.bulkWrite(
		due.slice(0, MAX_QUEUED).map(({ key, spec }) => ({
			updateOne: {
				filter: { key },
				update: {
					$min: { priority },
					$set: { expiresAt },
					$setOnInsert: {
						fetchedAt: null,
						listings: 0,
						nameAt: 0,
						nextFetchAt: new Date(now),
						scrap: null,
						spec,
					},
				},
				upsert: true,
			},
		})),
		{ ordered: false }
	);
}

/**
 * What an item trades for on backpack.tf by its own row, keys too; null while
 * there is no price young enough. Puts the item in line like a trade's.
 */
export async function listedPrice(
	catalog: PriceCatalog,
	item: ItemSpec
): Promise<{ listings: number; scrap: number; updatedAt: string } | null> {
	const target = priceTarget(catalog, item);
	if (!target) {
		return null;
	}
	const now = Date.now();
	const { key } = target;
	const row = await Tf2ItemPriceModel.findOne({ key }).lean<PriceRow>();
	if (ENV.BACKPACK_TF_ACCESS_TOKEN) {
		await queue(
			new Map([[key, target]]),
			new Map<string, PriceRow>(row ? [[key, row]] : []),
			PRICE_PRIORITY.trade,
			now
		).catch(() => undefined);
	}
	// Any whole number of scrap will do: only the listings' own price is read.
	const price = rowPrice(row ?? undefined, 1, now);
	return price?.updatedAt
		? {
				listings: price.listings,
				scrap: price.scrap,
				updatedAt: price.updatedAt,
			}
		: null;
}

interface PriceRows {
	/** The item, or the key a retired event key counts as. */
	current: (item: ItemSpec) => ItemSpec;
	now: number;
	rowOf: (item: ItemSpec) => PriceRow | undefined;
	scrapPerKey: number;
}

/** The rows of these items, read at once; null while keys have no price. */
async function readRows(
	items: readonly ItemSpec[],
	priority: PricePriority
): Promise<PriceRows | null> {
	const scrapPerKey = await keyScrap();
	if (scrapPerKey === null) {
		return null;
	}
	const catalog = await tradingDeps().catalog();
	const current = (item: ItemSpec) => asCurrentKey(catalog, item);
	const targets = new Map<string, PriceTarget>();
	for (const item of items.map(current)) {
		const target = METAL_SCRAP.has(item.defindex)
			? null
			: priceTarget(catalog, item);
		if (target) {
			targets.set(target.key, target);
		}
	}
	const now = Date.now();
	const found = await Tf2ItemPriceModel.find(
		{ key: { $in: [...targets.keys()] } },
		{
			expiresAt: 1,
			fetchedAt: 1,
			key: 1,
			listings: 1,
			priority: 1,
			saleHighs: 1,
			saleScrap: 1,
			scrap: 1,
		}
	).lean<PriceRow[]>();
	const rows = new Map(found.map((row) => [row.key, row]));
	if (ENV.BACKPACK_TF_ACCESS_TOKEN) {
		// Two pages may queue the same new item at once; the next view retries.
		await queue(targets, rows, priority, now).catch(() => undefined);
	}
	return {
		current,
		now,
		rowOf: (item) => {
			const target = priceTarget(catalog, item);
			return target ? rows.get(target.key) : undefined;
		},
		scrapPerKey,
	};
}

/**
 * The prices of these items. Never fails: trades and backpacks are shown
 * without prices while those cannot be read.
 */
export async function loadItemPrices(
	items: readonly ItemSpec[],
	priority: PricePriority = PRICE_PRIORITY.trade
): Promise<PriceOf> {
	if (items.length === 0) {
		return noPrices;
	}
	try {
		// The key's row is the measure of every other price.
		const read = await readRows([...items, A_KEY], priority);
		if (!read) {
			return noPrices;
		}
		const { current, now, rowOf, scrapPerKey } = read;
		const market = rowPrice(rowOf(A_KEY), scrapPerKey, now);
		const keyRate = market ? wholeScrap(market.scrap) : scrapPerKey;
		return (item) =>
			currencyPrice(current(item).defindex, keyRate, market) ??
			rowPrice(rowOf(item), keyRate, now);
	} catch {
		return noPrices;
	}
}

/**
 * The scrap a key trades for on backpack.tf; null without a price young
 * enough.
 */
export async function marketKeyScrap(
	catalog: PriceCatalog
): Promise<number | null> {
	const target = priceTarget(catalog, A_KEY);
	const row = target
		? await Tf2ItemPriceModel.findOne({ key: target.key }).lean<PriceRow>()
		: null;
	return rowPrice(row ?? undefined, 1, Date.now())?.scrap ?? null;
}

/** What a key counts for in a sale price, by its `marketKeyScrap`. */
export const saleKeyRate = (
	market: number | null,
	scrapPerKey: number
): number | null => market && Math.max(scrapPerKey, market);

/**
 * The scrap a key counts for when the site sells an item asked for in keys:
 * the market's price, never less than the shop's. Null without a market price
 * young enough: nothing is sold on the shop's word alone (#524).
 */
export async function saleKeyScrap(
	catalog: PriceCatalog,
	scrapPerKey: number
): Promise<number | null> {
	return saleKeyRate(await marketKeyScrap(catalog), scrapPerKey);
}

/**
 * The scrap the site itself sells these items for (#524): stricter than the
 * prices above, which are a guide (./sale-price.ts). A key sells at its own
 * backpack.tf price like any other item, and never for less than in the shop;
 * only metal has a fixed value. Never fails: what cannot be priced is not
 * sold. `toShow` is for a page that takes no orders.
 */
export async function loadSalePrices(
	items: readonly ItemSpec[],
	toShow = false
): Promise<(item: ItemSpec) => number | undefined> {
	const none = () => undefined;
	if (items.length === 0) {
		return none;
	}
	try {
		const read = await readRows(
			// The key's row is needed for every item asked for in keys (./refresh.ts).
			[...items, A_KEY],
			PRICE_PRIORITY.trade
		);
		if (!read) {
			return none;
		}
		const { current, now, rowOf, scrapPerKey } = read;
		// Traders count every key the same: one row for all of them.
		const keySale = saleScrapOf(rowOf(A_KEY), now, toShow);
		return (item) => {
			if (current(item).defindex === KEY) {
				return keySale && Math.max(scrapPerKey, keySale);
			}
			return (
				METAL_SCRAP.get(item.defindex) ?? saleScrapOf(rowOf(item), now, toShow)
			);
		};
	} catch {
		return none;
	}
}

/** A backpack's items with their prices; a copy Steam won't trade has none. */
export async function pricedBackpack(
	items: readonly OwnedItem[]
): Promise<OwnedItem[]> {
	const priceOf = await loadItemPrices(
		items.filter((item) => item.tradable).map((item) => item.spec),
		PRICE_PRIORITY.backpack
	);
	return items.map((item) => {
		const price = item.tradable ? priceOf(item.spec) : undefined;
		return price ? { ...item, price } : item;
	});
}
