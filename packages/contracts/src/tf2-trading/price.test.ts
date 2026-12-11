// Prices in keys and metal only, metal counted in scrap; and the Steam ids
// and trade offer links the board accepts.
import { describe, expect, test } from "bun:test";

import {
	comparePrices,
	formatPrice,
	MAX_PRICE_KEYS,
	MAX_PRICE_SCRAP,
	priceCovers,
	priceSchema,
	refinedToScrap,
	SCRAP_PER_RECLAIMED,
	SCRAP_PER_REFINED,
	scrapToRefined,
} from "./price";
import {
	steamId64Schema,
	tradeOfferPartner,
	tradeOfferUrlSchema,
} from "./steam";

const accepts =
	(schema: { safeParse: (v: unknown) => { success: boolean } }) =>
	(value: unknown): boolean =>
		schema.safeParse(value).success;

describe("priceSchema", () => {
	const valid = accepts(priceSchema);

	test("keys and scrap, at least one of them", () => {
		expect(priceSchema.parse({ keys: 2, scrap: 12 })).toEqual({
			keys: 2,
			scrap: 12,
		});
		expect(valid({ keys: 1, scrap: 0 })).toBe(true);
		expect(valid({ keys: 0, scrap: 1 })).toBe(true);
		expect(valid({ keys: 0, scrap: 0 })).toBe(false);
	});

	test("bounded, whole and never negative", () => {
		expect(valid({ keys: MAX_PRICE_KEYS, scrap: MAX_PRICE_SCRAP })).toBe(true);
		expect(valid({ keys: MAX_PRICE_KEYS + 1, scrap: 0 })).toBe(false);
		expect(valid({ keys: 0, scrap: MAX_PRICE_SCRAP + 1 })).toBe(false);
		expect(valid({ keys: 1.5, scrap: 0 })).toBe(false);
		expect(valid({ keys: 0, scrap: 0.5 })).toBe(false);
		expect(valid({ keys: -1, scrap: 5 })).toBe(false);
		expect(valid({ keys: 1, scrap: -1 })).toBe(false);
		expect(valid({ keys: Number.NaN, scrap: 1 })).toBe(false);
		expect(valid({ keys: Number.POSITIVE_INFINITY, scrap: 1 })).toBe(false);
	});

	test("both fields are required numbers", () => {
		expect(valid({ keys: 1 })).toBe(false);
		expect(valid({ scrap: 1 })).toBe(false);
		expect(valid({ keys: "1", scrap: 0 })).toBe(false);
		expect(valid(5)).toBe(false);
		expect(valid(null)).toBe(false);
	});

	test("no other currency fits in a price", () => {
		for (const extra of ["usd", "cents", "credits", "gems", "currency"]) {
			expect(valid({ keys: 1, scrap: 0, [extra]: 20 })).toBe(false);
		}
	});
});

describe("metal written in refined", () => {
	test("the units", () => {
		expect(SCRAP_PER_RECLAIMED).toBe(3);
		expect(SCRAP_PER_REFINED).toBe(9);
		expect(MAX_PRICE_SCRAP).toBe(10_000 * SCRAP_PER_REFINED);
	});

	test("refinedToScrap reads whole scrap only", () => {
		expect(refinedToScrap("2")).toBe(18);
		expect(refinedToScrap("1.33")).toBe(12);
		expect(refinedToScrap("0.11")).toBe(1);
		expect(refinedToScrap("0.88")).toBe(8);
		expect(refinedToScrap("1.00")).toBe(9);
		expect(refinedToScrap(" 2 ")).toBe(18);
		expect(refinedToScrap("0")).toBe(0);
	});

	test("refinedToScrap refuses what is not a number of scrap", () => {
		for (const text of [
			"1.5",
			"0.99",
			"1.3",
			"1.34",
			"-1",
			"abc",
			"",
			"1,33",
			"1e2",
			"1234567",
		]) {
			expect(refinedToScrap(text)).toBeUndefined();
		}
	});

	test("scrapToRefined writes it the way traders do", () => {
		expect(scrapToRefined(12)).toBe("1.33");
		expect(scrapToRefined(1)).toBe("0.11");
		expect(scrapToRefined(8)).toBe("0.88");
		expect(scrapToRefined(18)).toBe("2");
		expect(scrapToRefined(0)).toBe("0");
	});

	test("every amount of scrap round trips", () => {
		for (let scrap = 0; scrap <= 200; scrap += 1) {
			expect(refinedToScrap(scrapToRefined(scrap))).toBe(scrap);
		}
		expect(refinedToScrap(scrapToRefined(MAX_PRICE_SCRAP))).toBe(
			MAX_PRICE_SCRAP
		);
	});

	test("formatPrice", () => {
		expect(formatPrice({ keys: 2, scrap: 12 })).toBe("2 keys, 1.33 ref");
		expect(formatPrice({ keys: 1, scrap: 0 })).toBe("1 key");
		expect(formatPrice({ keys: 0, scrap: 1 })).toBe("0.11 ref");
		expect(formatPrice({ keys: 0, scrap: 27 })).toBe("3 ref");
	});
});

describe("comparing prices", () => {
	test("priceCovers needs at least the keys and at least the metal", () => {
		const ask = { keys: 2, scrap: 9 };
		expect(priceCovers({ keys: 2, scrap: 9 }, ask)).toBe(true);
		expect(priceCovers({ keys: 3, scrap: 18 }, ask)).toBe(true);
		expect(priceCovers({ keys: 1, scrap: 9 }, ask)).toBe(false);
		expect(priceCovers({ keys: 2, scrap: 8 }, ask)).toBe(false);
	});

	test("priceCovers never turns keys into metal or metal into keys", () => {
		expect(priceCovers({ keys: 100, scrap: 0 }, { keys: 0, scrap: 1 })).toBe(
			false
		);
		expect(
			priceCovers({ keys: 0, scrap: MAX_PRICE_SCRAP }, { keys: 1, scrap: 0 })
		).toBe(false);
	});

	test("comparePrices orders by keys, then metal", () => {
		const prices = [
			{ keys: 2, scrap: 0 },
			{ keys: 0, scrap: 50 },
			{ keys: 1, scrap: 12 },
			{ keys: 1, scrap: 3 },
		];
		expect([...prices].sort(comparePrices)).toEqual([
			{ keys: 0, scrap: 50 },
			{ keys: 1, scrap: 3 },
			{ keys: 1, scrap: 12 },
			{ keys: 2, scrap: 0 },
		]);
		expect(comparePrices({ keys: 1, scrap: 5 }, { keys: 1, scrap: 5 })).toBe(0);
	});
});

describe("steamId64Schema", () => {
	const valid = accepts(steamId64Schema);

	test("the SteamID64 of an individual account", () => {
		expect(valid("76561197960265729")).toBe(true);
		expect(valid("76561198520000001")).toBe(true);
	});

	test("refuses account id 0, other lengths and other forms", () => {
		expect(valid("76561197960265728")).toBe(false);
		expect(valid("7656119796026572")).toBe(false);
		expect(valid("765611979602657290")).toBe(false);
		expect(valid("86561198520000001")).toBe(false);
		expect(valid("STEAM_0:1:123")).toBe(false);
		expect(valid("[U:1:246]")).toBe(false);
		expect(valid(" 76561198520000001")).toBe(false);
		expect(valid("abc")).toBe(false);
		expect(valid("")).toBe(false);
		expect(valid(76_561_198_520_000_001n)).toBe(false);
	});
});

describe("tradeOfferUrlSchema", () => {
	const valid = accepts(tradeOfferUrlSchema);
	const LINK =
		"https://steamcommunity.com/tradeoffer/new/?partner=123&token=AbCd1234";

	test("the link exactly as Steam writes it, trimmed", () => {
		expect(tradeOfferUrlSchema.parse(LINK)).toBe(LINK);
		expect(tradeOfferUrlSchema.parse(`  ${LINK}\n`)).toBe(LINK);
		expect(
			valid(
				"https://steamcommunity.com/tradeoffer/new/?partner=1234567890&token=Ab_d-234"
			)
		).toBe(true);
	});

	test.each([
		["plain http", LINK.replace("https://", "http://")],
		[
			"another host",
			LINK.replace("steamcommunity.com", "steamcommunity.com.evil.tf"),
		],
		[
			"a look-alike host",
			LINK.replace("steamcommunity.com", "steamcornmunity.com"),
		],
		["a host in the user part", LINK.replace("https://", "https://evil.tf@")],
		["another path", LINK.replace("/tradeoffer/new/", "/tradeoffer/new")],
		["an extra parameter", `${LINK}&next=https://evil.tf`],
		["a fragment", `${LINK}#x`],
		[
			"swapped parameters",
			"https://steamcommunity.com/tradeoffer/new/?token=AbCd1234&partner=123",
		],
		["a 7 character token", LINK.slice(0, -1)],
		["a 9 character token", `${LINK}5`],
		["a token with other characters", LINK.replace("AbCd1234", "AbCd<234")],
		[
			"no partner",
			"https://steamcommunity.com/tradeoffer/new/?partner=&token=AbCd1234",
		],
		["an 11 digit partner", LINK.replace("partner=123", "partner=12345678901")],
		["a script link", "javascript:alert(1)"],
		["text before the link", `see ${LINK}`],
		["nothing", ""],
	])("refuses %s", (_what, url) => {
		expect(valid(url)).toBe(false);
	});

	test("tradeOfferPartner reads the account id of a valid link only", () => {
		expect(tradeOfferPartner(LINK)).toBe("123");
		expect(tradeOfferPartner(`${LINK}&x=1`)).toBeUndefined();
		expect(
			tradeOfferPartner("https://example.com/?partner=123")
		).toBeUndefined();
	});
});
