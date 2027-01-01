// Fills tf2_item_prices from backpack.tf, one item a run (#1375). backpack.tf
// does not say how many requests it allows, so there is at most one a minute
// for all servers together; a 429 or a refusal stops them all for as
// long as asked. The rows and the pause are in the database, so a deploy
// starts nothing again.

import { type ItemSpec, specKey } from "@hype/contracts/tf2-trading/item-spec";
import {
	RateLimitModel,
	type Tf2ItemPriceDoc,
	Tf2ItemPriceModel,
} from "@hype/db";

import { ENV } from "../../../env.server";
import { hitMongo } from "../../../lib/rate-limit";
import { tradingDeps } from "../trading/live-deps";
import { type ListingsAnswer, readListings } from "./backpack-tf";
import {
	KEY,
	keyScrap,
	marketKeyScrap,
	PRICE_MAX_AGE_MS,
	PRICE_PRIORITY,
	saleKeyRate,
	wholeScrap,
} from "./item-prices";
import {
	type ListingPrice,
	priceOfListings,
	salePriceOfListings,
} from "./listing-price";
import { listingNames } from "./price-query";
import { nextSale, type SaleFields } from "./sale-price";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

const SLOT_KEY = "tf2.prices.request";
/** Just under the job's minute, so two servers never ask in the same one. */
const SLOT_MS = 55_000;
const PAUSE_KEY = "tf2.prices.pause";
/** After a 401 or a 403. */
const REFUSED_PAUSE_MS = HOUR_MS;

const TRADE_REFRESH_MS = 6 * HOUR_MS;
const BACKPACK_REFRESH_MS = 24 * HOUR_MS;
/** After an answer that could not be read. */
const RETRY_MS = 10 * MINUTE_MS;
/**
 * Every this many minutes the longest overdue row goes first, so a busy board
 * does not keep backpack items waiting for good.
 */
const FAIR_TURN = 4;

export interface PriceRefresh {
	/** The name asked for. */
	name?: string;
	outcome:
		| "failed"
		| "idle"
		| "limited"
		| "no-shop-prices"
		| "no-token"
		| "paused"
		| "priced"
		| "refused"
		| "removed"
		| "unpriced";
	/** Of a refusal: 401 or 403. */
	status?: number;
}

type PriceRow = Pick<Tf2ItemPriceDoc, "key" | "nameAt" | "priority" | "spec"> &
	Partial<Pick<Tf2ItemPriceDoc, "fetchedAt" | "scrap"> & SaleFields>;

async function pause(ms: number, now: number): Promise<void> {
	await RateLimitModel.updateOne(
		{ key: PAUSE_KEY },
		{ $set: { count: 1, resetAt: new Date(now + ms) } },
		{ upsert: true }
	);
}

/** True while backpack.tf is to be left alone, or was asked this minute. */
async function mustWait(now: number): Promise<boolean> {
	const paused = await RateLimitModel.exists({
		key: PAUSE_KEY,
		resetAt: { $gt: new Date(now) },
	});
	return Boolean(paused) || (await hitMongo(SLOT_KEY, SLOT_MS)).count > 1;
}

async function nextRow(now: number): Promise<PriceRow | null> {
	const fair = Math.floor(now / MINUTE_MS) % FAIR_TURN === 0;
	return await Tf2ItemPriceModel.findOne({
		nextFetchAt: { $lte: new Date(now) },
	})
		.sort(fair ? { nextFetchAt: 1 } : { priority: 1, nextFetchAt: 1 })
		.lean<PriceRow>();
}

const saveRow = (key: string, fields: Partial<Tf2ItemPriceDoc>) =>
	Tf2ItemPriceModel.updateOne({ key }, { $set: fields });

/**
 * What a row becomes once backpack.tf has answered about one of its names. An
 * answer without a price does not take away one that is young enough to show:
 * it may be a bad moment of backpack.tf, and the next round asks again.
 */
export function answeredRow(
	row: Pick<PriceRow, "fetchedAt" | "nameAt" | "priority" | "scrap">,
	price: ListingPrice | null,
	names: number,
	now: number
): Partial<Tf2ItemPriceDoc> {
	if (!price && row.nameAt + 1 < names) {
		// The next name's turn, at the next run.
		return { nameAt: row.nameAt + 1 };
	}
	const refreshMs =
		row.priority === PRICE_PRIORITY.trade
			? TRADE_REFRESH_MS
			: BACKPACK_REFRESH_MS;
	const nextFetchAt = new Date(now + refreshMs);
	const young =
		row.scrap &&
		row.fetchedAt &&
		now - row.fetchedAt.getTime() <= PRICE_MAX_AGE_MS;
	if (!price && young) {
		return { nameAt: 0, nextFetchAt };
	}
	return {
		fetchedAt: new Date(now),
		listings: price?.listings ?? 0,
		nameAt: price ? row.nameAt : 0,
		nextFetchAt,
		scrap: price?.scrap ?? null,
	};
}

interface Asked {
	/** What a key counts for in the price shown as a guide. */
	guideKey: number;
	name: string;
	names: number;
	now: number;
	row: PriceRow;
	/** What a key counts for in a sale price; null = no sale price now. */
	saleKey: number | null;
	tool: boolean;
}

async function saveAnswer(
	answer: ListingsAnswer,
	{ guideKey, name, names, now, row, saleKey, tool }: Asked
): Promise<PriceRefresh> {
	if (answer.outcome === "limited") {
		await pause(answer.retryMs, now);
		return { name, outcome: "limited" };
	}
	if (answer.outcome === "refused") {
		await pause(REFUSED_PAUSE_MS, now);
		return { name, outcome: "refused", status: answer.status };
	}
	if (answer.outcome === "failed") {
		await saveRow(row.key, { nextFetchAt: new Date(now + RETRY_MS) });
		return { name, outcome: "failed" };
	}
	const listings = answer.outcome === "listings" ? answer.listings : [];
	const wanted = { keyScrap: guideKey, name, spec: row.spec, tool };
	const price = priceOfListings(listings, wanted);
	const salePrice =
		saleKey === null
			? null
			: salePriceOfListings(listings, { ...wanted, keyScrap: saleKey });
	const fields = answeredRow(row, price, names, now);
	await saveRow(row.key, {
		...fields,
		// Only with a full answer: another name of the item may come first.
		...(fields.nextFetchAt ? nextSale(row, salePrice, now) : {}),
	});
	return { name, outcome: price ? "priced" : "unpriced" };
}

/** Asks backpack.tf for the one item that waited longest, if it may. */
export async function refreshNextPrice(
	fetchImpl: typeof fetch = fetch
): Promise<PriceRefresh> {
	const token = ENV.BACKPACK_TF_ACCESS_TOKEN;
	if (!token) {
		return { outcome: "no-token" };
	}
	const scrapPerKey = await keyScrap();
	if (scrapPerKey === null) {
		return { outcome: "no-shop-prices" };
	}
	const now = Date.now();
	const row = await nextRow(now);
	if (!row) {
		return { outcome: "idle" };
	}
	const catalog = await tradingDeps().catalog();
	const spec: ItemSpec = row.spec;
	const names = listingNames(catalog, spec);
	const name = names[row.nameAt] ?? names[0];
	// Left the game files, or stored under a key this code no longer writes.
	if (!name || specKey(spec) !== row.key) {
		await Tf2ItemPriceModel.deleteOne({ key: row.key });
		return { outcome: "removed" };
	}
	if (await mustWait(now)) {
		return { outcome: "paused" };
	}
	const answer = await readListings({ fetch: fetchImpl, name, token });
	// The key's own listings ask metal, and its first price needs no other.
	const isKey = spec.defindex === KEY;
	const market = isKey ? null : await marketKeyScrap(catalog);
	return await saveAnswer(answer, {
		guideKey: market ? wholeScrap(market) : scrapPerKey,
		name,
		names: names.length,
		now,
		row,
		saleKey: isKey ? scrapPerKey : saleKeyRate(market, scrapPerKey),
		tool: catalog.item(spec.defindex)?.kind === "tool",
	});
}
