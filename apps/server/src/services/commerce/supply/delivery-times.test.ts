// Supply Store delivery times and gem prices, without a database: the days of
// each rarity, a bundle's slowest item, the 1 day floor, and gem prices with
// their clean rounding and floors.
import { describe, expect, test } from "bun:test";

import { supplyOfferUpdateSchema } from "@hype/contracts/supply";
import {
	SUPPLY_DEAL_HIGH_TIER,
	SUPPLY_DROP_DEFAULTS,
	SUPPLY_DROP_QUALITIES,
	supplyDropSettingsSchema,
} from "@hype/contracts/supply-drop";

import { mergeDropSettings } from "./daily-drop-settings";
import {
	bundleDeliveryHours,
	cleanGems,
	dealDeliveryDays,
	deliveryHoursOf,
	dropDeliveryDays,
	dropSalePrice,
	gemPrice,
	orderDeliveryHours,
} from "./delivery-times";

const { deals, rarities } = SUPPLY_DROP_DEFAULTS;

describe("delivery days", () => {
	test("a drop takes longer the rarer its item", () => {
		const days = Object.fromEntries(
			SUPPLY_DROP_QUALITIES.map((q) => [q, dropDeliveryDays(q, rarities)])
		);
		expect(days).toEqual({
			Corrupted: 7,
			Divine: 7,
			Epic: 3,
			Exotic: 7,
			Grand: 7,
			Holy: 7,
			Legendary: 4,
			Lost: 7,
			Mythic: 5,
			Rare: 3,
			Sacred: 7,
			Uncommon: 3,
		});
		// Anything outside the drop's rarities: 1 day.
		expect(dropDeliveryDays("Common", rarities)).toBe(1);
	});

	test("a deal takes 1 day, 2 for Legendary and rarer", () => {
		expect(dealDeliveryDays("Common", deals)).toBe(1);
		expect(dealDeliveryDays("Epic", deals)).toBe(1);
		expect(dealDeliveryDays("Legendary", deals)).toBe(2);
		expect(dealDeliveryDays("Lost", deals)).toBe(2);
		expect(SUPPLY_DEAL_HIGH_TIER[0]).toBe("Legendary");
	});

	test("staff days follow the settings", () => {
		const tuned = {
			...rarities,
			Mythic: { ...rarities.Mythic, deliveryDays: 6 },
		};
		expect(dropDeliveryDays("Mythic", tuned)).toBe(6);
		expect(
			dealDeliveryDays("Mythic", { deliveryDays: 2, highTierDeliveryDays: 3 })
		).toBe(3);
	});

	test("hours never go below 1 day or above 7", () => {
		expect(deliveryHoursOf(0)).toBe(24);
		expect(deliveryHoursOf(3)).toBe(72);
		expect(deliveryHoursOf(10)).toBe(168);
		expect(orderDeliveryHours(0)).toBe(24);
		expect(orderDeliveryHours(6)).toBe(24);
		expect(orderDeliveryHours(48)).toBe(48);
	});

	test("a bundle takes the time of its slowest item", () => {
		const shopRare = { buyable: true, quality: "Rare" };
		const shopLegendary = { buyable: true, quality: "Legendary" };
		const rareLegendary = { buyable: false, quality: "Legendary" };
		const rareHoly = { buyable: false, quality: "Holy" };
		expect(bundleDeliveryHours([shopRare, rareLegendary], rarities)).toBe(96);
		expect(
			bundleDeliveryHours([rareHoly, shopRare, rareLegendary], rarities)
		).toBe(168);
		// What the shop sells takes 1 day, whatever its rarity.
		expect(bundleDeliveryHours([shopRare, shopLegendary], rarities)).toBe(24);
		expect(
			bundleDeliveryHours([{ buyable: false, quality: "Common" }], rarities)
		).toBe(24);
		expect(bundleDeliveryHours([], rarities)).toBe(24);
	});

	test("the contract refuses less than a day", () => {
		expect(
			supplyOfferUpdateSchema.safeParse({ deliveryHours: 23 }).success
		).toBe(false);
		expect(
			supplyOfferUpdateSchema.safeParse({ deliveryHours: 0 }).success
		).toBe(false);
		expect(
			supplyOfferUpdateSchema.safeParse({ deliveryHours: 24 }).success
		).toBe(true);
		const zero = {
			...SUPPLY_DROP_DEFAULTS,
			rarities: { ...rarities, Rare: { ...rarities.Rare, deliveryDays: 0 } },
		};
		expect(supplyDropSettingsSchema.safeParse(zero).success).toBe(false);
		const instantDeals = {
			...SUPPLY_DROP_DEFAULTS,
			deals: { ...deals, deliveryDays: 0 },
		};
		expect(supplyDropSettingsSchema.safeParse(instantDeals).success).toBe(
			false
		);
	});
});

describe("gem prices", () => {
	test("rounds up to a clean number", () => {
		expect(cleanGems(0.2)).toBe(1);
		expect(cleanGems(42.1)).toBe(43);
		expect(cleanGems(101)).toBe(110);
		expect(cleanGems(166.63)).toBe(170);
		expect(cleanGems(299.97)).toBe(300);
		expect(cleanGems(8333.3)).toBe(8400);
		expect(cleanGems(16_666.6)).toBe(17_000);
	});

	test("the credit price at 30 cents a gem, never below the floor", () => {
		// 899.99 credits = 3000 gems.
		expect(gemPrice(89_999, 3000)).toBe(3000);
		// Below the floor: the floor.
		expect(gemPrice(30_000, 3000)).toBe(3000);
		// 12,345.67 credits = 41,152.2 gems → 42,000.
		expect(gemPrice(1_234_567, 3000)).toBe(42_000);
		expect(gemPrice(1_234_567, 50_000)).toBe(50_000);
	});

	test("the default floors are the credit floors in gems", () => {
		for (const q of SUPPLY_DROP_QUALITIES) {
			const { floorPrice, gemFloor } = rarities[q];
			if (gemFloor !== null) {
				expect(gemFloor).toBe(gemPrice(floorPrice, 1));
			}
		}
		expect(rarities.Legendary.gemFloor).toBe(3000);
		expect(rarities.Mythic.gemFloor).toBe(8400);
		expect(rarities.Holy.gemFloor).toBe(10_000);
		expect(rarities.Lost.gemFloor).toBe(17_000);
	});

	test("only the top two tiers (Legendary and rarer) sell for gems", () => {
		const gems = SUPPLY_DROP_QUALITIES.filter(
			(q) => rarities[q].gemFloor !== null
		);
		expect(gems).toEqual([...SUPPLY_DEAL_HIGH_TIER]);
		expect(gems).not.toContain("Epic");
	});

	test("a drop pick keeps one currency", () => {
		expect(dropSalePrice(8999, rarities.Rare)).toEqual({
			currency: "credits",
			price: 8999,
		});
		expect(dropSalePrice(120_000, rarities.Legendary)).toEqual({
			currency: "gems",
			price: 4000,
		});
		expect(dropSalePrice(10_000, rarities.Mythic)).toEqual({
			currency: "gems",
			price: 8400,
		});
	});
});

describe("saved settings", () => {
	test("a row saved before delivery days and gem floors reads the defaults", () => {
		const old = {
			deals: {
				...deals,
				deliveryDays: undefined,
				enabled: true,
				highTierDeliveryDays: undefined,
			},
			enabled: true,
			markupPercent: SUPPLY_DROP_DEFAULTS.markupPercent,
			maxCount: SUPPLY_DROP_DEFAULTS.maxCount,
			minCount: SUPPLY_DROP_DEFAULTS.minCount,
			perPlayerLimit: SUPPLY_DROP_DEFAULTS.perPlayerLimit,
			rarities: {
				Legendary: { floorPrice: 90_000, stock: 3, weight: 2 },
			},
		};
		const merged = mergeDropSettings(old);
		// The shop has the daily deals: a saved "on" is ignored.
		expect(merged.deals.enabled).toBe(false);
		expect(merged.deals.deliveryDays).toBe(1);
		expect(merged.deals.highTierDeliveryDays).toBe(2);
		expect(merged.rarities.Legendary).toEqual({
			deliveryDays: 4,
			floorPrice: 90_000,
			gemFloor: 3000,
			stock: 3,
			weight: 2,
		});
	});

	test("staff can sell a top rarity for credits (no gem floor)", () => {
		const saved = {
			...SUPPLY_DROP_DEFAULTS,
			rarities: {
				...rarities,
				Legendary: { ...rarities.Legendary, gemFloor: null },
			},
		};
		const merged = mergeDropSettings(saved);
		expect(merged.rarities.Legendary.gemFloor).toBeNull();
		expect(dropSalePrice(89_999, merged.rarities.Legendary)).toEqual({
			currency: "credits",
			price: 89_999,
		});
	});
});
