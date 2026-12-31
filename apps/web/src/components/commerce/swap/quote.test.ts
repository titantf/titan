/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import type { TradebotConfig } from "@/components/tradebot/types";

import { type Asset, findPair, type Pair } from "./pairs";
import {
	assetText,
	choicesOf,
	cleanAmount,
	maxAmount,
	packBonus,
	type SwapFacts,
	startAmount,
	swapQuote,
	tradeTerms,
	typedSide,
	worthText,
} from "./quote";

const config: TradebotConfig = {
	botOffersOff: "off",
	botOnline: true,
	botSendsOffers: false,
	botSteamId: "76561198000000001",
	enabled: true,
	exchange: {
		creditPackages: [
			{ creditsCents: 81_000, refined: 3 },
			{ creditsCents: 648_000, refined: 24 },
			{ creditsCents: 818_000, refined: 30 },
		],
		gemsPerKey: 38_025,
		gemsPerRefined: 900,
		maxKeys: 26,
		maxRefined: 200,
	},
	keysPerMonth: 1,
	keysPerYear: 10,
	maxMonths: 12,
	mode: "bot",
	orderTtlMinutes: 30,
	ordersPaused: false,
	plans: [
		{ keys: 1, months: 1 },
		{ keys: 10, months: 12 },
	],
	tradeUrl: "https://steamcommunity.com/tradeoffer/new/?partner=1&token=x",
};

const facts = (over: Partial<SwapFacts> = {}): SwapFacts => ({
	cards: true,
	gemCreditCents: 30,
	gems: 12_500,
	lifetime: false,
	stock: {
		key: { priceCents: 250, quantity: 8 },
		refined: { priceCents: 5, quantity: 40 },
	},
	trade: { bot: true, config, open: true, rates: config.exchange },
	...over,
});

const pair = (pay: Asset, get: Asset): Pair => {
	const found = findPair(pay, get);
	if (!found) {
		throw new Error(`${pay} to ${get} is not a pair`);
	}
	return found;
};
const convert = pair("gems", "credits");
const plus = pair("keys", "plus");
const packs = pair("refined", "credits");

describe("both sides", () => {
	const cases: [Pair, string, number, number][] = [
		[convert, "100", 100, 3000],
		[pair("refined", "gems"), "5", 5, 4500],
		[pair("keys", "gems"), "2", 2, 76_050],
		[packs, "24", 24, 648_000],
		[plus, "12", 10, 12],
		[pair("card", "keys"), "2", 500, 2],
	];
	test.each(cases)("%o for %s", (each, raw, pay, get) => {
		expect(swapQuote(each, raw, facts())).toMatchObject({
			get,
			pay,
			ready: true,
			reason: null,
		});
	});

	test("nothing typed: nothing to do, and nothing to complain about", () => {
		expect(swapQuote(convert, "", facts())).toMatchObject({
			ready: false,
			reason: null,
		});
	});

	test("the player types what the server is asked for", () => {
		expect(typedSide(convert)).toBe("pay");
		expect(typedSide(pair("card", "keys"))).toBe("get");
		expect(typedSide(plus)).toBe("get");
	});
});

describe("Max", () => {
	test("gems count in, and stock caps what is paid by card", () => {
		expect(maxAmount(convert, facts())).toBe(12_500);
		expect(maxAmount(pair("card", "refined"), facts())).toBe(40);
	});
	test("trades stop at what the bot takes", () => {
		expect(maxAmount(pair("refined", "gems"), facts())).toBe(200);
		expect(maxAmount(plus, facts())).toBe(12);
		expect(maxAmount(packs, facts())).toBe(30);
	});
});

describe("who takes a trade", () => {
	const desk = {
		creditPackages: [],
		gemsPerRefined: 800,
		last: null,
		maxRefined: 100,
		order: null,
		ttlHours: 24,
		tradeUrl: "https://steamcommunity.com/tradeoffer/new/?partner=2&token=y",
	};

	test("the bot, on its own rates", () => {
		expect(tradeTerms(config, undefined)).toMatchObject({
			bot: true,
			open: true,
			rates: { gemsPerRefined: 900 },
		});
		expect(tradeTerms({ ...config, botOnline: false }, undefined)?.open).toBe(
			false
		);
		expect(
			tradeTerms({ ...config, ordersPaused: true }, undefined)
		).toMatchObject({
			bot: true,
			open: false,
			paused: true,
		});
	});

	test("staff, on the desk's rates; unknown until both have loaded", () => {
		const manual = { ...config, mode: "manual" as const };
		expect(tradeTerms(manual, undefined)).toBeNull();
		expect(tradeTerms(undefined, desk)).toBeNull();
		expect(tradeTerms(manual, desk)).toMatchObject({
			bot: false,
			open: true,
			rates: { gemsPerRefined: 800 },
		});
		expect(tradeTerms(manual, { ...desk, tradeUrl: null })?.open).toBe(false);
	});
});

describe("reasons", () => {
	const reason = (each: Pair, raw: string, over?: Partial<SwapFacts>) => {
		const quote = swapQuote(each, raw, facts(over));
		expect(quote.ready).toBe(false);
		return quote.reason;
	};

	test("low balance", () => {
		expect(reason(convert, "", { gems: 0 })).toBe(
			"You have no gems to convert."
		);
		expect(reason(convert, "20000")).toBe("You have 12,500 gems.");
	});

	test("empty stock, and more than there is", () => {
		const stock = {
			key: { priceCents: 250, quantity: 0 },
			refined: { priceCents: 5, quantity: 0 },
		};
		expect(reason(pair("card", "refined"), "1", { stock })).toContain(
			"No Refined Metal"
		);
		expect(reason(pair("card", "keys"), "1", { stock })).toContain(
			"No TF2 keys are"
		);
		expect(reason(pair("card", "keys"), "9")).toBe("Only 8 in stock.");
	});

	test("trades paused, cards closed, nothing to buy", () => {
		const trade = { bot: true, config, open: false, rates: config.exchange };
		expect(reason(plus, "1", { trade })).toContain("bot is offline");
		expect(reason(plus, "1", { trade: { ...trade, bot: false } })).toContain(
			"Trades are paused."
		);
		expect(reason(plus, "1", { lifetime: true })).toContain("lifetime");
		expect(reason(pair("card", "refined"), "1", { cards: false })).toBe(
			"Card payments are closed right now."
		);
	});

	test("paused by staff: every trade says so and to send nothing", () => {
		const paused = (over: Partial<TradebotConfig> = {}) =>
			tradeTerms({ ...config, ordersPaused: true, ...over }, undefined);
		const noKeys = { ...config.exchange, maxKeys: 0 };
		for (const each of [plus, packs, pair("refined", "gems")]) {
			for (const trade of [paused(), paused({ botOnline: false })]) {
				const quote = swapQuote(each, "3", facts({ trade }));
				expect(quote).toMatchObject({ closed: true, ready: false });
				expect(quote.reason).toStartWith("Trades are paused right now. ");
				expect(quote.reason).toContain("Don't send items");
			}
		}
		expect(
			reason(pair("keys", "gems"), "1", { trade: paused({ exchange: noKeys }) })
		).toContain("Trades are paused right now.");
		// What needs no trade goes on.
		expect(swapQuote(convert, "100", facts({ trade: paused() })).ready).toBe(
			true
		);
	});

	test("credits come in packs only", () => {
		expect(reason(packs, "7")).toBe(
			"Credits come in packs of 3, 24 or 30 Refined Metal."
		);
	});

	test("too much for one trade", () => {
		expect(reason(pair("refined", "gems"), "201")).toBe(
			"The most in one order is 200 Refined Metal."
		);
		expect(reason(plus, "13")).toBe(
			"The most in one order is 12 months of Titan+."
		);
	});
});

describe("amounts", () => {
	test("only digits count", () => {
		expect(cleanAmount("1,000 gems")).toBe("1000");
		expect(cleanAmount("-007")).toBe("7");
		expect(cleanAmount("abc")).toBe("");
	});

	test("a decimal point never makes the amount bigger", () => {
		// Key by key: the point stays in the field, what comes after it goes.
		let raw = "";
		for (const key of "1.5") {
			raw = cleanAmount(raw + key);
		}
		expect(raw).toBe("1.");
		expect(swapQuote(convert, raw, facts()).amount).toBe(1);
		expect(swapQuote(convert, cleanAmount("0.5"), facts()).amount).toBe(0);
	});

	test("a trade starts with a price on screen", () => {
		for (const each of [plus, packs, pair("refined", "gems")]) {
			const raw = startAmount(each, facts());
			expect(swapQuote(each, raw, facts()).ready).toBe(true);
		}
		expect(startAmount(convert, facts())).toBe("");
	});

	test("one tap picks a pack, a plan or a round number", () => {
		expect(choicesOf(packs, facts()).map((c) => c.amount)).toEqual([3, 24, 30]);
		expect(choicesOf(plus, facts()).map((c) => c.note)).toEqual([
			null,
			"Save 2 keys",
		]);
		const round = choicesOf(pair("card", "keys"), facts());
		expect(round.map((c) => c.amount)).toEqual([1, 5]);
	});

	test("words are exact and know one from many", () => {
		expect(assetText("gems", 12_500)).toBe("12,500 gems");
		expect(assetText("keys", 1)).toBe("1 TF2 key");
		expect(assetText("plus", 12)).toBe("12 months of Titan+");
	});

	test("a pack says what it gives over converting", () => {
		const quote = swapQuote(packs, "30", facts());
		expect(packBonus(quote, facts())).toBe(8000);
		expect(packBonus(swapQuote(packs, "3", facts()), facts())).toBe(0);
	});

	test("only items the site sells have a dollar price", () => {
		expect(worthText("keys", 2, facts())).toBe("About $5.00");
		expect(worthText("gems", 1000, facts())).toBeNull();
	});
});
