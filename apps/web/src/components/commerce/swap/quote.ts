// What the swap card says for a pair and an amount: both sides, the most one
// may ask for, and the reason when it cannot go on (#1734). Every rate comes
// from the server. Pure rules, tested in quote.test.ts.
import type { BotRates } from "@hype/contracts/bot-exchange";
import { currencyWords } from "@/components/core/currency-words";
import { keysFor, type TradebotConfig } from "@/components/tradebot/types";
import { wholeAmount } from "@/lib/amount";
import { formatCreditsFull, formatNumberFull } from "@/lib/format";

import type { MetalDesk } from "../exchange/types";
import { formatUsd } from "../format";
import type { ExchangeOverview } from "../types";
import { type Asset, isColouredGem, type Pair, type Side } from "./pairs";

/** The most the server takes in one conversion or checkout. */
const MOST = 1_000_000;

/** Who takes a Steam trade, on which terms. */
export interface TradeTerms {
	/** The trade bot takes it; if not, staff check the trade by hand. */
	bot: boolean;
	/** The Titan+ prices; null while keys are not taken. */
	config: TradebotConfig | null;
	/** Trades are taken right now. */
	open: boolean;
	/** Staff paused new trades with the bot. */
	paused?: boolean;
	rates: Pick<BotRates, "creditPackages" | "gemsPerRefined" | "maxRefined"> &
		Partial<BotRates>;
}

/** The terms the site has now; null until they are known. */
export function tradeTerms(
	config: TradebotConfig | undefined,
	desk: MetalDesk | undefined
): TradeTerms | null {
	if (config?.mode === "bot") {
		return {
			bot: true,
			config,
			open: config.botOnline && !config.ordersPaused,
			paused: config.ordersPaused,
			rates: config.exchange,
		};
	}
	if (!(config && desk)) {
		return null;
	}
	const { creditPackages, gemsPerRefined, maxRefined, tradeUrl } = desk;
	return {
		bot: false,
		// Staff credit keys by hand only on a site that never had a bot.
		config: config.mode === "manual" ? config : null,
		open: Boolean(tradeUrl),
		rates: { creditPackages, gemsPerRefined, maxRefined },
	};
}

export interface SwapFacts {
	/** The card checkout works. */
	cards: boolean;
	gemCreditCents: number;
	gems: number;
	/** Titan+ for life: more months would buy nothing. */
	lifetime: boolean;
	stock: ExchangeOverview["stock"];
	/** Null when trades could not be read. */
	trade: TradeTerms | null;
}

/** The side the player types; the other one follows from the rate. */
export const typedSide = ({ get, kind }: Pair): Side =>
	kind === "card" || get === "plus" ? "get" : "pay";

const LEADING_ZEROS = /^0+/;

/** Whole amounts only: a pasted "1,000 gems" works, and "1.5" is never 15. */
export const cleanAmount = (raw: string): string =>
	wholeAmount(raw).replace(LEADING_ZEROS, "").slice(0, 7);

/** What the amount starts on, so a trade shows its price at once. */
export function startAmount(pair: Pair, facts: SwapFacts): string {
	if (pair.kind !== "trade") {
		return "";
	}
	if (pair.get === "credits") {
		return String(facts.trade?.rates.creditPackages[0]?.refined ?? "");
	}
	return pair.pay === "refined" ? "5" : "1";
}

/** "1 gem", "12,400 gems": never shortened, it is what the player pays. */
const exact = (n: number, one: string): string =>
	`${formatNumberFull(n)} ${n === 1 ? one : `${one}s`}`;

/** An amount in words: "3 Refined Metal", "2 months of Titan+". */
export function assetText(asset: Asset, amount: number): string {
	if (isColouredGem(asset)) {
		return currencyWords(asset, amount);
	}
	switch (asset) {
		case "gems":
			return exact(amount, "gem");
		case "credits":
			return formatCreditsFull(amount, { unit: true });
		case "keys":
			return exact(amount, "TF2 key");
		case "plus":
			return `${exact(amount, "month")} of Titan+`;
		case "refined":
			return `${formatNumberFull(amount)} Refined Metal`;
		default:
			return formatUsd(amount);
	}
}

const stockOf = (pair: Pair, { stock }: SwapFacts) =>
	pair.get === "keys" ? stock.key : stock.refined;

/** The most of the typed side one order takes, whatever the balance. */
export function mostOf(pair: Pair, facts: SwapFacts): number {
	const { trade } = facts;
	if (pair.kind === "convert") {
		return MOST;
	}
	if (pair.kind === "card") {
		return Math.min(MOST, stockOf(pair, facts).quantity);
	}
	if (pair.get === "plus") {
		return trade?.config?.maxMonths ?? 0;
	}
	if (pair.get === "credits") {
		return Math.max(
			0,
			...(trade?.rates.creditPackages ?? []).map((p) => p.refined)
		);
	}
	return (
		(pair.pay === "keys" ? trade?.rates.maxKeys : trade?.rates.maxRefined) ?? 0
	);
}

/** The same with the player's gems counted in: what the Max button sets. */
export function maxAmount(pair: Pair, facts: SwapFacts): number {
	const most = mostOf(pair, facts);
	return pair.kind === "convert" ? Math.min(most, facts.gems) : most;
}

/** The other side of `amount`; null when nothing is offered for it. */
function otherSide(
	pair: Pair,
	amount: number,
	facts: SwapFacts
): number | null {
	const { trade } = facts;
	if (pair.kind === "convert") {
		return amount * facts.gemCreditCents;
	}
	if (pair.kind === "card") {
		return amount * stockOf(pair, facts).priceCents;
	}
	if (!trade) {
		return null;
	}
	if (pair.get === "plus") {
		return trade.config ? keysFor(trade.config, amount) : null;
	}
	if (pair.get === "credits") {
		return (
			trade.rates.creditPackages.find((p) => p.refined === amount)
				?.creditsCents ?? null
		);
	}
	const rate =
		pair.pay === "keys" ? trade.rates.gemsPerKey : trade.rates.gemsPerRefined;
	return rate ? amount * rate : null;
}

function cardClosed(pair: Pair, facts: SwapFacts): string | null {
	const stock = stockOf(pair, facts);
	if (!(facts.cards && stock.priceCents)) {
		return "Card payments are closed right now.";
	}
	return stock.quantity < 1
		? `No ${pair.get === "keys" ? "TF2 keys are" : "Refined Metal is"} in stock right now.`
		: null;
}

/** Why no trade is taken; the player is always told to send nothing. */
function whyPaused(trade: TradeTerms | null): string {
	if (trade?.paused) {
		return "Trades are paused right now.";
	}
	return trade?.bot
		? "The trade bot is offline, so trades are paused."
		: "Trades are paused.";
}

function tradeClosed(pair: Pair, { lifetime, trade }: SwapFacts) {
	if (pair.get === "plus" && lifetime) {
		return "You already have lifetime Titan+, so there is nothing to pay for. Thank you for your support!";
	}
	const byKeys = pair.pay === "keys";
	if (
		byKeys &&
		pair.get === "gems" &&
		!(trade?.paused || trade?.rates.maxKeys)
	) {
		return "TF2 keys can't be exchanged for gems right now.";
	}
	if (trade?.open && (trade.config || !byKeys)) {
		return null;
	}
	return `${whyPaused(trade)} Don't send items to any account until this page shows your order.`;
}

/** Closed whatever the amount is. */
function closedReason(pair: Pair, facts: SwapFacts): string | null {
	switch (pair.kind) {
		case "convert":
			return facts.gems < 1 ? "You have no gems to convert." : null;
		case "card":
			return cardClosed(pair, facts);
		default:
			return tradeClosed(pair, facts);
	}
}

/** Why a typed amount is not taken. */
function amountReason(pair: Pair, amount: number, facts: SwapFacts): string {
	const max = maxAmount(pair, facts);
	if (pair.get === "credits" && pair.kind === "trade") {
		const packs = (facts.trade?.rates.creditPackages ?? []).map((p) =>
			formatNumberFull(p.refined)
		);
		const last = packs.pop();
		return `Credits come in packs of ${packs.length > 0 ? `${packs.join(", ")} or ` : ""}${last} Refined Metal.`;
	}
	if (pair.kind === "convert" && amount > facts.gems) {
		return `You have ${exact(facts.gems, "gem")}.`;
	}
	return pair.kind === "card"
		? `Only ${formatNumberFull(max)} in stock.`
		: `The most in one order is ${assetText(pair.get === "plus" ? "plus" : pair.pay, max)}.`;
}

export interface SwapQuote {
	/** The typed amount; 0 without one. */
	amount: number;
	/** Closed whatever the amount is, so the amount is not asked for. */
	closed: boolean;
	/** Both sides in their own unit (credits and dollars in cents). */
	get: number;
	max: number;
	pay: number;
	ready: boolean;
	/** Why the button is off; null when it is on or nothing is typed. */
	reason: string | null;
}

export function swapQuote(
	pair: Pair,
	raw: string,
	facts: SwapFacts
): SwapQuote {
	// A lone point is no number yet.
	const amount = Number(cleanAmount(raw)) || 0;
	const max = maxAmount(pair, facts);
	const closed = closedReason(pair, facts);
	const across = amount > 0 ? otherSide(pair, amount, facts) : 0;
	const wrong = amount > 0 && (amount > max || across === null);
	const typed = typedSide(pair);
	return {
		amount,
		closed: closed !== null,
		get: typed === "get" ? amount : (across ?? 0),
		max,
		pay: typed === "pay" ? amount : (across ?? 0),
		ready: !(closed || wrong) && amount > 0,
		reason: closed ?? (wrong ? amountReason(pair, amount, facts) : null),
	};
}

/* ------------------------------ one-tap amounts ----------------------------- */

export interface Choice {
	amount: number;
	label: string;
	note: string | null;
}

const STEPS = [1, 5, 10, 30];

/** Amounts one tap away: the credit packs, the Titan+ plans, or round numbers. */
export function choicesOf(pair: Pair, facts: SwapFacts): Choice[] {
	const { trade } = facts;
	if (pair.kind === "convert") {
		return [];
	}
	if (pair.get === "credits") {
		return (trade?.rates.creditPackages ?? []).map((pack) => ({
			amount: pack.refined,
			label: formatNumberFull(pack.refined),
			note: null,
		}));
	}
	if (pair.get === "plus") {
		const config = trade?.config;
		return (config?.plans ?? []).map((plan) => {
			const saved = config ? plan.months * config.keysPerMonth - plan.keys : 0;
			return {
				amount: plan.months,
				label: exact(plan.months, "month"),
				note: saved > 0 ? `Save ${exact(saved, "key")}` : null,
			};
		});
	}
	const max = maxAmount(pair, facts);
	return STEPS.filter((step) => step <= max).map((step) => ({
		amount: step,
		label: formatNumberFull(step),
		note: null,
	}));
}

/** What an item costs on the site's own card shop; null without a price. */
export function worthText(
	asset: Asset,
	amount: number,
	{ stock }: SwapFacts
): string | null {
	const price =
		(asset === "keys" && stock.key.priceCents) ||
		(asset === "refined" && stock.refined.priceCents);
	return price && amount > 0 ? `About ${formatUsd(amount * price)}` : null;
}

/** Credits a pack gives over the same metal taken as gems and converted. */
export function packBonus(quote: SwapQuote, facts: SwapFacts): number {
	const perRefined = facts.trade?.rates.gemsPerRefined ?? 0;
	return Math.max(0, quote.get - quote.pay * perRefined * facts.gemCreditCents);
}
