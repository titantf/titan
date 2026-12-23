// What each merchant can talk about on his page, from the page's own live
// data: the Supply Store page, the market pulse and the Bank (the Handler has
// his own file, handler-news.ts). Pure, so the words can be tested; the order
// is what he says first.

import { plainText } from "@hype/contracts/colour-codes";
import type { MarketPulse } from "@hype/contracts/market-browse";
import type { MerchantEvent, MerchantId } from "@hype/contracts/merchants";
import type { SupplyOffer, SupplyPage } from "@hype/contracts/supply";

import type { ExchangeOverview } from "@/components/commerce/types";
import { countLabel, formatCredits, formatNumber } from "@/lib/format";

/** One thing a merchant can say about the page right now. */
export interface MerchantNews<Id extends MerchantId = MerchantId> {
	event: MerchantEvent<Id>;
	/** Same key, same news: he does not repeat it unasked. */
	key: string;
	/** A contract he told the viewer about (remembered, so it is not new). */
	seen?: string;
	values: Record<string, string>;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** "under a minute", "5 minutes", "3 hours", "2 days". */
export function untilLabel(ms: number): string {
	if (ms < MINUTE) {
		return "under a minute";
	}
	if (ms < HOUR) {
		return countLabel(Math.round(ms / MINUTE), "minute");
	}
	if (ms < 2 * DAY) {
		return countLabel(Math.round(ms / HOUR), "hour");
	}
	return countLabel(Math.round(ms / DAY), "day");
}

/** "$4.99 credits" or "250 gems". */
export function priceLabel(currency: SupplyOffer["currency"], price: number) {
	return currency === "gems"
		? `${formatNumber(price)} gems`
		: formatCredits(price, { unit: true });
}

/** The time left until `iso`, in words. */
export const until = (iso: string, nowMs: number) =>
	untilLabel(Math.max(0, Date.parse(iso) - nowMs));

/** Few enough left to hurry: 3 or a tenth of the stock, whichever is more. */
function runningLow(offer: SupplyOffer): number | null {
	const { stock } = offer;
	if (!stock || stock.remaining <= 0) {
		return null;
	}
	const low = Math.max(3, Math.ceil(stock.total / 10));
	return stock.remaining <= low ? stock.remaining : null;
}

function dropNews(offer: SupplyOffer): MerchantNews<"quartermaster"> | null {
	const item = offer.title;
	if (offer.state === "sold_out") {
		return { event: "dropSoldOut", key: `out:${offer.id}`, values: { item } };
	}
	if (offer.state !== "live") {
		return null;
	}
	const left = runningLow(offer);
	return left === null
		? { event: "dailyDrop", key: `drop:${offer.id}`, values: { item } }
		: {
				event: "dropLow",
				key: `low:${offer.id}:${left}`,
				values: { item, left: formatNumber(left) },
			};
}

function dealNews(offer: SupplyOffer): MerchantNews<"quartermaster"> | null {
	const was = offer.compareAtPrice;
	if (offer.state !== "live" || was === null || was <= offer.price) {
		return null;
	}
	return {
		event: "deal",
		key: `deal:${offer.id}`,
		values: {
			item: offer.title,
			percent: String(Math.round(((was - offer.price) / was) * 100)),
			price: priceLabel(offer.currency, offer.price),
			was: priceLabel(offer.currency, was),
		},
	};
}

/** The Quartermaster: today's drop, a deal, the viewer's crates, restock. */
export function supplyNews(page: SupplyPage): MerchantNews<"quartermaster">[] {
	const nowMs = Date.parse(page.now);
	const news: MerchantNews<"quartermaster">[] = [];
	const { rotation, waiting } = page;
	const drop = rotation?.drop
		? page.offers.find((offer) => offer.rotation === "drop")
		: undefined;
	const dropped = drop ? dropNews(drop) : null;
	if (dropped) {
		news.push(dropped);
	}
	const deals = rotation?.deals
		? page.offers.filter((offer) => offer.rotation === "deal")
		: [];
	for (const deal of deals) {
		const said = dealNews(deal);
		if (said) {
			news.push(said);
			break;
		}
	}
	if (waiting && waiting.count > 0 && waiting.nextDeliverAt) {
		news.push({
			event: "delivery",
			key: `delivery:${waiting.count}:${waiting.nextDeliverAt}`,
			values: {
				count: formatNumber(waiting.count),
				time: until(waiting.nextDeliverAt, nowMs),
			},
		});
	}
	if (!page.offers.some((offer) => offer.state === "live")) {
		news.push({ event: "empty", key: "empty", values: {} });
	}
	if (rotation) {
		news.push({
			event: "restock",
			key: `restock:${rotation.nextAt}`,
			values: { time: until(rotation.nextAt, nowMs) },
		});
	}
	return news;
}

const newest = <T>(list: readonly T[], at: (entry: T) => string) =>
	list.reduce<T | undefined>(
		(best, entry) =>
			best === undefined || Date.parse(at(entry)) > Date.parse(at(best))
				? entry
				: best,
		undefined
	);

export const credits = (cents: number) => formatCredits(cents, { unit: true });

/** The Broker: the last sale, a new listing, what moves, what is wanted. */
export function marketNews(pulse: MarketPulse): MerchantNews<"broker">[] {
	const news: MerchantNews<"broker">[] = [];
	// A sale whose time was rebuilt from an old listing is not news.
	const sale = newest(
		pulse.ticker.filter((entry) => !entry.approximate),
		(entry) => entry.soldAt
	);
	if (sale) {
		news.push({
			event: "sale",
			key: `sale:${sale.id}`,
			values: { item: plainText(sale.item.name), price: credits(sale.price) },
		});
	}
	const listing = newest(
		pulse.justListed.filter((entry) => entry.price !== null),
		(entry) => entry.createdAt
	);
	if (listing?.price) {
		news.push({
			event: "listed",
			key: `listed:${listing.id}`,
			values: {
				item: plainText(listing.item.name),
				price: credits(listing.price),
			},
		});
	}
	const [hot] = pulse.mostTraded;
	if (hot && hot.volume24h >= 2) {
		news.push({
			event: "hot",
			key: `hot:${hot.item.id}`,
			values: {
				count: formatNumber(hot.volume24h),
				item: plainText(hot.item.name),
			},
		});
	}
	const [wanted] = pulse.wanted;
	if (wanted && wanted.wanted > 0) {
		news.push({
			event: "wanted",
			key: `wanted:${wanted.item.id}:${wanted.topOrder}`,
			values: {
				count: formatNumber(wanted.wanted),
				item: plainText(wanted.item.name),
				price: credits(wanted.topOrder),
			},
		});
	}
	const { forSale, sold24h } = pulse.facts;
	news.push(
		sold24h > 0
			? {
					event: "busy",
					key: `busy:${sold24h}`,
					values: {
						forSale: formatNumber(forSale),
						sold: formatNumber(sold24h),
					},
				}
			: {
					event: "quiet",
					key: `quiet:${forSale}`,
					values: { forSale: formatNumber(forSale) },
				}
	);
	return news;
}

/** The Bank data the Vaultkeeper reads. */
export type BankFacts = Pick<ExchangeOverview, "recent" | "wallets">;

/**
 * The Vaultkeeper: the viewer's order still being handled, then what is in
 * his wallets. `null` is a visitor, who is asked to sign in.
 */
export function bankNews(
	bank: BankFacts | null
): MerchantNews<"vaultkeeper">[] {
	if (!bank) {
		return [{ event: "signedOut", key: "signed-out", values: {} }];
	}
	const news: MerchantNews<"vaultkeeper">[] = [];
	const open = bank.recent.find(
		(order) => order.status === "pending" || order.status === "awaiting_trade"
	);
	if (open) {
		news.push({ event: "waiting", key: `waiting:${open.id}`, values: {} });
	}
	const { credits: cents, gems, luckycoins } = bank.wallets;
	if (cents > 0) {
		news.push({
			event: "credits",
			key: `credits:${cents}`,
			values: { credits: credits(cents) },
		});
	}
	if (gems > 0) {
		news.push({
			event: "gems",
			key: `gems:${gems}`,
			values: { gems: countLabel(gems, "gem") },
		});
	}
	if (cents <= 0 && gems <= 0 && luckycoins <= 0) {
		news.push({ event: "empty", key: "empty", values: {} });
	}
	return news;
}
