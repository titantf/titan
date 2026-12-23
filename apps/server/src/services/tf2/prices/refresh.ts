// Fills tf2_item_prices from backpack.tf, one item a run (#1375). backpack.tf
// does not say how many requests it allows, so there is at most one a minute
// for all servers together; a 429 or a refused token stops them all for as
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
import { keyScrap, PRICE_PRIORITY } from "./item-prices";
import { type ListingPrice, priceOfListings } from "./listing-price";
import { listingNames } from "./price-query";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

const SLOT_KEY = "tf2.prices.request";
/** Just under the job's minute, so two servers never ask in the same one. */
const SLOT_MS = 55_000;
const PAUSE_KEY = "tf2.prices.pause";
/** A refused token does not mend itself. */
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
}

type PriceRow = Pick<Tf2ItemPriceDoc, "key" | "nameAt" | "priority" | "spec">;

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

/** What a row becomes once backpack.tf has answered about one of its names. */
export function answeredRow(
	row: Pick<Tf2ItemPriceDoc, "nameAt" | "priority">,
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
	return {
		fetchedAt: new Date(now),
		listings: price?.listings ?? 0,
		nameAt: price ? row.nameAt : 0,
		nextFetchAt: new Date(now + refreshMs),
		scrap: price?.scrap ?? null,
	};
}

interface Asked {
	name: string;
	names: number;
	now: number;
	row: PriceRow;
	scrapPerKey: number;
	tool: boolean;
}

async function saveAnswer(
	answer: ListingsAnswer,
	{ name, names, now, row, scrapPerKey, tool }: Asked
): Promise<PriceRefresh> {
	if (answer.outcome === "limited" || answer.outcome === "refused") {
		const ms = answer.outcome === "limited" ? answer.retryMs : REFUSED_PAUSE_MS;
		await pause(ms, now);
		return { name, outcome: answer.outcome };
	}
	if (answer.outcome === "failed") {
		await saveRow(row.key, { nextFetchAt: new Date(now + RETRY_MS) });
		return { name, outcome: "failed" };
	}
	const price =
		answer.outcome === "listings"
			? priceOfListings(answer.listings, {
					keyScrap: scrapPerKey,
					name,
					spec: row.spec,
					tool,
				})
			: null;
	await saveRow(row.key, answeredRow(row, price, names, now));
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
	return await saveAnswer(answer, {
		name,
		names: names.length,
		now,
		row,
		scrapPerKey,
		tool: catalog.item(spec.defindex)?.kind === "tool",
	});
}
