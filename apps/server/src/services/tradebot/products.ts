// What a bot order gives and gets. The rates are the exchange's own: 900 gems
// per Refined Metal, the credit packages, and Titan+ in keys. A key has no
// gem rate of its own, so it is worth the Refined Metal its shop price buys.
import {
	BOT_ORDER_MAX_KEYS,
	type BotItem,
	type BotOrderRequest,
	type BotProduct,
	type BotRates,
} from "@hype/contracts/bot-exchange";
import { METAL_ORDER_MAX_REFINED } from "@hype/contracts/exchange-hub";

import {
	BUY_GEMS_PER_REFINED,
	MAX_EXCHANGE_AMOUNT,
} from "../commerce/constants";
import { getStock } from "../commerce/exchange";
import {
	METAL_CREDIT_PACKAGES,
	metalOrderValue,
} from "../commerce/metal-orders";
import { priceInKeys, type TradebotConfig } from "./config";
import { TradebotError } from "./errors";

/** The fixed terms of an order: what is given, what is paid out. */
export interface OrderTerms {
	give: BotItem;
	keysRequired: number;
	months: number;
	/** Gems, or credits in cents. */
	payout: number;
	product: BotProduct;
	refinedRequired: number;
}

/** An order row of any age: rows from before this had keys and Titan+ only. */
export interface TermsLean {
	give?: BotItem | null;
	keysRequired: number;
	months: number;
	payout?: number | null;
	product?: BotProduct | null;
	refinedRequired?: number | null;
}

export const orderTerms = (o: TermsLean): OrderTerms => ({
	give: o.give ?? "keys",
	keysRequired: o.keysRequired,
	months: o.months,
	payout: o.payout ?? 0,
	product: o.product ?? "plus",
	refinedRequired: o.refinedRequired ?? 0,
});

/** How many items the offer must hold, all of the kind `give`. */
export const itemsRequired = (o: TermsLean): number =>
	o.give === "refined" ? (o.refinedRequired ?? 0) : o.keysRequired;

const plural = (n: number, one: string, many: string) =>
	`${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

export const itemsText = (give: BotItem, count: number): string =>
	give === "refined"
		? `${count.toLocaleString("en-US")} Refined Metal`
		: plural(count, "key", "keys");

/** "4,500 gems", or "$5.00 in credits" for an amount in cents. */
export const walletText = (
	currency: "credits" | "gems",
	amount: number
): string =>
	currency === "gems"
		? plural(amount, "gem", "gems")
		: `$${(amount / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })} in credits`;

export const payoutText = (o: OrderTerms): string =>
	o.product === "plus"
		? `${plural(o.months, "month", "months")} of Titan+`
		: walletText(o.product, o.payout);

/** Gems for one key at today's shop prices; 0 while either price is unset. */
export const gemsPerKey = (keyCents: number, refinedCents: number): number =>
	keyCents > 0 && refinedCents > 0
		? Math.floor((BUY_GEMS_PER_REFINED * keyCents) / refinedCents)
		: 0;

export async function botRates(): Promise<BotRates> {
	const stock = await getStock();
	const perKey = gemsPerKey(stock.key.priceCents, stock.refined.priceCents);
	return {
		creditPackages: METAL_CREDIT_PACKAGES,
		gemsPerKey: perKey,
		gemsPerRefined: BUY_GEMS_PER_REFINED,
		// One order never pays more than one exchange order may.
		maxKeys:
			perKey > 0
				? Math.min(BOT_ORDER_MAX_KEYS, Math.floor(MAX_EXCHANGE_AMOUNT / perKey))
				: 0,
		maxRefined: METAL_ORDER_MAX_REFINED,
	};
}

const invalidAmount = (message: string) =>
	new TradebotError(400, "INVALID_AMOUNT", message);

async function gemsForKeys(keys: number): Promise<OrderTerms> {
	const rates = await botRates();
	if (rates.maxKeys < 1) {
		throw invalidAmount("Keys cannot be traded for gems right now");
	}
	if (keys > rates.maxKeys) {
		throw invalidAmount(`Choose between 1 and ${rates.maxKeys} keys`);
	}
	return {
		give: "keys",
		keysRequired: keys,
		months: 0,
		payout: keys * rates.gemsPerKey,
		product: "gems",
		refinedRequired: 0,
	};
}

function plusTerms(months: number, config: TradebotConfig): OrderTerms {
	if (!Number.isInteger(months) || months < 1 || months > config.maxMonths) {
		throw new TradebotError(
			400,
			"INVALID_MONTHS",
			`Choose between 1 and ${config.maxMonths} months`
		);
	}
	return {
		give: "keys",
		keysRequired: priceInKeys(months, config),
		months,
		payout: 0,
		product: "plus",
		refinedRequired: 0,
	};
}

/** The terms of a new order at today's rates, or 400 when it is not offered. */
export function termsFor(
	request: BotOrderRequest,
	config: TradebotConfig
): OrderTerms | Promise<OrderTerms> {
	if ("months" in request) {
		return plusTerms(request.months, config);
	}
	const { amount, give, want } = request;
	if (!Number.isInteger(amount) || amount < 1) {
		throw invalidAmount("Choose at least 1");
	}
	if (give === "keys") {
		if (want === "credits") {
			throw invalidAmount("Credits are sold for Refined Metal only");
		}
		return gemsForKeys(amount);
	}
	return {
		give: "refined",
		keysRequired: 0,
		months: 0,
		payout: metalOrderValue({ refined: amount, want }).amount,
		product: want,
		refinedRequired: amount,
	};
}

/** Same request as the stored order (the rate may have moved since). */
export function sameTerms(order: TermsLean, request: BotOrderRequest): boolean {
	const o = orderTerms(order);
	return "months" in request
		? o.product === "plus" && o.months === request.months
		: o.product === request.want &&
				o.give === request.give &&
				itemsRequired(o) === request.amount;
}
