// The prices the Outpost shows beside TF2 items (#1375). Keys and metal are
// priced by the shop; every other item by its row in tf2_item_prices, which
// only the tf2-item-prices job fills (./refresh.ts). A page view never waits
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
import { type PriceTarget, priceTarget } from "./price-query";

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

const KEY = 5021;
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

/** Gems for a value in scrap, at the gems the shop pays for refined metal. */
export const scrapToGems = (scrap: number): number =>
	Math.round((scrap * BUY_GEMS_PER_REFINED) / SCRAP_PER_REFINED);

/** What a key or a piece of metal is worth; undefined for any other item. */
export function currencyPrice(
	defindex: number,
	scrapPerKey: number
): ItemPrice | undefined {
	const scrap = defindex === KEY ? scrapPerKey : METAL_SCRAP.get(defindex);
	return scrap === undefined
		? undefined
		: {
				gems: scrapToGems(scrap),
				keyScrap: scrapPerKey,
				listings: 0,
				scrap,
				source: defindex === KEY ? "shop" : "metal",
			};
}

type PriceRow = Pick<
	Tf2ItemPriceDoc,
	"expiresAt" | "fetchedAt" | "key" | "listings" | "priority" | "scrap"
>;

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

/** The prices of these items, read at once. */
async function readPrices(
	items: readonly ItemSpec[],
	priority: PricePriority
): Promise<PriceOf> {
	const scrapPerKey = await keyScrap();
	if (scrapPerKey === null) {
		return noPrices;
	}
	const catalog = await tradingDeps().catalog();
	const targets = new Map<string, PriceTarget>();
	for (const item of items) {
		const target = currencyPrice(item.defindex, scrapPerKey)
			? null
			: priceTarget(catalog, item);
		if (target) {
			targets.set(target.key, target);
		}
	}
	const now = Date.now();
	const found = await Tf2ItemPriceModel.find(
		{ key: { $in: [...targets.keys()] } },
		{ expiresAt: 1, fetchedAt: 1, key: 1, listings: 1, priority: 1, scrap: 1 }
	).lean<PriceRow[]>();
	const rows = new Map(found.map((row) => [row.key, row]));
	if (ENV.BACKPACK_TF_ACCESS_TOKEN) {
		// Two pages may queue the same new item at once; the next view retries.
		await queue(targets, rows, priority, now).catch(() => undefined);
	}
	return (item) => {
		const currency = currencyPrice(item.defindex, scrapPerKey);
		if (currency) {
			return currency;
		}
		const target = priceTarget(catalog, item);
		return target
			? rowPrice(rows.get(target.key), scrapPerKey, now)
			: undefined;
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
		return await readPrices(items, priority);
	} catch {
		return noPrices;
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
