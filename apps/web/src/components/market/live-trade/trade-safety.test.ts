/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	diffOffers,
	estimateOffer,
	findSwaps,
	GEM_VALUE_CENTS,
	isSameOffer,
	lookAlike,
	newAccountDays,
	valueGap,
} from "./trade-safety";
import type { Offer, TradeItem } from "./types";

const item = (
	id: string,
	name: string,
	quality: string,
	value: number | null,
	image = `${id}.png`,
	type = "Trail"
): TradeItem => ({
	inventoryItemId: id,
	item: {
		description: "",
		id: `def-${id}`,
		image,
		legacyId: null,
		name,
		price: 0,
		quality,
		type,
	},
	tradable: true,
	value,
	valueSource: value === null ? null : "sales",
});

const ITEMS: Record<string, TradeItem> = Object.fromEntries(
	[
		item("crown", "Crown Trail", "Legendary", 1850),
		item("show", "Showstopper", "Legendary", 1246, "show.png"),
		item("show-rare", "Showstopper", "Rare", 310, "show.png"),
		item("show-mythic", "Showstopper", "Mythic", 4000, "show.png"),
		item("shovv", "Showstoper", "Legendary", 40, "other.png"),
		item("twin", "Stage Lights", "Legendary", null, "show.png"),
		item("soul", "Lost Soul", "Exotic", null),
		item("gift", "Gift", "Common", 60),
		item("key", "Chest Key", "Common", 250, "key.png", "Key"),
	].map((entry) => [entry.inventoryItemId, entry])
);

const offer = (items: string[], credits = 0, gems = 0): Offer => ({
	credits,
	gems,
	items,
});

describe("estimateOffer", () => {
	test("adds priced items, credits at face value and gems at $0.30", () => {
		expect(estimateOffer(offer(["crown", "gift"], 250, 10), ITEMS)).toEqual({
			total: 1850 + 60 + 250 + 10 * GEM_VALUE_CENTS,
			unpriced: 0,
		});
	});

	test("items with no market price are left out and counted", () => {
		expect(estimateOffer(offer(["soul", "gift", "missing"]), ITEMS)).toEqual({
			total: 60,
			unpriced: 2,
		});
	});
});

describe("valueGap", () => {
	test("even trades and small gaps stay quiet", () => {
		expect(valueGap(offer(["show"]), offer(["crown"]), ITEMS).level).toBe(
			"none"
		);
		// 60 for 250 is a quarter of the value, but under $3.00 apart.
		expect(valueGap(offer(["key"]), offer(["gift"]), ITEMS)).toMatchObject({
			gap: 190,
			level: "none",
		});
	});

	test("warns when you get under 60% of what you give", () => {
		const gap = valueGap(offer(["crown"]), offer(["gift"], 500), ITEMS);
		expect(gap).toMatchObject({ gap: 1290, level: "uneven", unsure: false });
		// 1,246 for 1,850 is 67%: no warning.
		expect(valueGap(offer(["crown"]), offer(["show"]), ITEMS).level).toBe(
			"none"
		);
	});

	test("the player who gets more is not warned", () => {
		expect(valueGap(offer(["gift"]), offer(["crown"]), ITEMS)).toMatchObject({
			gap: 0,
			level: "none",
		});
	});

	test("an empty other side is a gift, whatever it is worth", () => {
		expect(valueGap(offer(["gift"]), offer([]), ITEMS).level).toBe(
			"nothing_back"
		);
		expect(valueGap(offer([]), offer([]), ITEMS).level).toBe("none");
	});

	test("says so when the side you get has unpriced items", () => {
		const gap = valueGap(offer(["crown"]), offer(["soul"]), ITEMS);
		expect(gap).toMatchObject({ level: "uneven", unsure: true });
	});
});

describe("diffOffers", () => {
	test("lists what was added, removed and changed", () => {
		const diff = diffOffers(
			offer(["show", "gift"], 250),
			offer(["show-rare", "gift"], 0, 5)
		);
		expect(diff).toEqual({
			added: ["show-rare"],
			credits: [250, 0],
			gems: [0, 5],
			removed: ["show"],
		});
		expect(isSameOffer(diff)).toBe(false);
		expect(isSameOffer(diffOffers(offer(["gift"]), offer(["gift"])))).toBe(
			true
		);
	});
});

describe("look-alike swaps", () => {
	const get = (id: string) => ITEMS[id] as TradeItem;

	test("same name, same picture and near-same names look alike", () => {
		expect(lookAlike(get("show"), get("show-rare"))).toBe("same_name");
		expect(lookAlike(get("show"), get("twin"))).toBe("same_picture");
		expect(lookAlike(get("show"), get("shovv"))).toBe("similar_name");
		expect(lookAlike(get("show"), get("crown"))).toBeNull();
		expect(lookAlike(get("show"), get("show"))).toBeNull();
		// Short names two letters apart are different items.
		expect(lookAlike(get("gift"), get("key"))).toBeNull();
	});

	test("reports an item replaced by a cheaper look-alike", () => {
		const swaps = findSwaps(
			offer(["show", "gift"]),
			offer(["gift", "show-rare"]),
			ITEMS
		);
		expect(swaps).toEqual([
			{ added: "show-rare", drop: 936, reason: "same_name", removed: "show" },
		]);
	});

	test("an unpriced look-alike is reported without an amount", () => {
		const swaps = findSwaps(offer(["show"]), offer(["twin"]), ITEMS);
		expect(swaps).toEqual([
			{ added: "twin", drop: null, reason: "same_picture", removed: "show" },
		]);
	});

	test("a pricier look-alike, or a different item, is not a swap", () => {
		expect(findSwaps(offer(["show"]), offer(["show-mythic"]), ITEMS)).toEqual(
			[]
		);
		expect(findSwaps(offer(["show"]), offer(["crown"]), ITEMS)).toEqual([]);
		expect(
			findSwaps(offer(["show"]), offer(["show", "show-rare"]), ITEMS)
		).toEqual([]);
	});
});

describe("newAccountDays", () => {
	const NOW = Date.UTC(2026, 10, 30, 12);
	const daysAgo = (days: number) =>
		new Date(NOW - days * 86_400_000).toISOString();

	test("counts whole days for accounts under a week old", () => {
		expect(newAccountDays(daysAgo(2.5), NOW)).toBe(2);
		expect(newAccountDays(daysAgo(0.2), NOW)).toBe(0);
		expect(newAccountDays(daysAgo(6.9), NOW)).toBe(6);
	});

	test("older accounts and bad dates get no note", () => {
		expect(newAccountDays(daysAgo(7), NOW)).toBeNull();
		expect(newAccountDays("not a date", NOW)).toBeNull();
	});
});
