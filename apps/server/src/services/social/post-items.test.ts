// Item tiles on system posts (#840): what a stored payload shows, what stays
// hidden, and which rows make up one lottery contribution. No database needed.
import { describe, expect, test } from "bun:test";

import type { CopyState, LinkedItem } from "../core/item-links";
import { itemRefOf, latestBatch } from "./activity-items";
import { POST_ITEMS_SHOWN, postItemsOf, storedItems } from "./post-items";
import { describeSystemPost } from "./system-post-describe";

const HAT = "65f0000000000000000000b1";
const HOLDER = "65f0000000000000000000c1";
const ctx = { actorName: "Ana", postId: "65f0000000000000000000a1" };

const hat: LinkedItem = {
	fn: "",
	id: HAT,
	image: "/assets/images/items/hat.png",
	name: "Fancy Hat",
	quality: "Rare",
	type: "Hat",
};

const show = (
	itemRefs: { itemId?: string; serial?: number }[],
	copy: Partial<CopyState> = {},
	itemTotal = itemRefs.length
) =>
	postItemsOf(
		{ itemRefs, itemTotal },
		{
			copies: new Map([
				["7", { itemId: HAT, privateOwner: null, wrapped: false, ...copy }],
			]),
			definitions: new Map([[HAT, hat]]),
		}
	);

describe("storedItems", () => {
	test("a post that only stored a count has no items", () => {
		expect(storedItems({ items: 3, valueCents: 500 })).toBeNull();
		expect(storedItems({ itemRefs: [], itemTotal: 3 })).toBeNull();
		expect(storedItems(null)).toBeNull();
	});

	test("drops malformed entries and keeps no more than a post shows", () => {
		const good = { itemId: HAT, serial: 7 };
		expect(
			storedItems({
				itemRefs: [good, null, "x", { itemId: "nope" }, { serial: "7" }],
				itemTotal: 5,
			})
		).toEqual({ itemRefs: [good], itemTotal: 5 });
		const many = Array.from({ length: 10 }, () => good);
		const stored = storedItems({ itemRefs: many });
		expect(stored?.itemRefs).toHaveLength(POST_ITEMS_SHOWN);
		expect(stored?.itemTotal).toBe(POST_ITEMS_SHOWN);
	});
});

describe("postItemsOf", () => {
	test("a copy opens its own page, an item without a serial the catalog's", () => {
		const out = show([{ itemId: HAT, serial: 7 }, { itemId: HAT }], {}, 9);
		expect(out?.list.map((item) => item.href)).toEqual([
			"/item/7",
			`/items/${HAT}`,
		]);
		expect(out?.list[0]).toMatchObject({ name: "Fancy Hat", quality: "Rare" });
		expect(out?.more).toBe(7);
	});

	test("a copy in a private inventory opens the catalog page", () => {
		const out = show([{ itemId: HAT, serial: 7 }], { privateOwner: HOLDER });
		expect(out?.list[0]?.href).toBe(`/items/${HAT}`);
		expect(JSON.stringify(out)).not.toContain(HOLDER);
	});

	test("a present never says what is in it", () => {
		const out = show([{ itemId: HAT, serial: 7 }], { wrapped: true });
		expect(out?.list).toHaveLength(1);
		expect(out?.list[0]?.id).toBe("");
		expect(JSON.stringify(out)).not.toContain("Fancy Hat");
		expect(JSON.stringify(out)).not.toContain(HAT);
	});

	test("an item that cannot be shown counts as one more", () => {
		const gone = "65f0000000000000000000b9";
		expect(show([{ itemId: HAT }, { itemId: gone }])?.more).toBe(1);
		expect(show([{ itemId: gone }])).toBeNull();
	});
});

describe("what the bridge stores", () => {
	test("a present by its serial alone, or not at all", () => {
		expect(itemRefOf({ itemId: HAT, serial: 7 })).toEqual({
			itemId: HAT,
			serial: 7,
		});
		expect(itemRefOf({ itemId: HAT })).toEqual({ itemId: HAT });
		expect(itemRefOf({ itemId: HAT, serial: 7, wrap: {} })).toEqual({
			serial: 7,
		});
		expect(itemRefOf({ itemId: HAT, wrap: {} })).toBeNull();
	});

	test("only the newest contribution's rows", () => {
		const first = new Date("2026-12-21T10:00:00Z");
		const second = new Date("2026-12-21T10:00:30Z");
		const rows = [
			{ createdAt: first, id: 1 },
			{ createdAt: second, id: 2 },
			{ createdAt: second, id: 3 },
		];
		expect(latestBatch(rows).map((row) => row.id)).toEqual([2, 3]);
		expect(latestBatch([])).toEqual([]);
	});
});

describe("describeSystemPost with items", () => {
	const payload = { items: 2, valueCents: 1250 };

	test("a contribution keeps its sentence and carries its items", () => {
		const items = show([{ itemId: HAT, serial: 7 }], {}, 2);
		const out = describeSystemPost("lottery_contribution", payload, {
			...ctx,
			items,
		});
		expect(out?.title).toBe("Ana has contributed 2 items");
		expect(out?.items?.list).toHaveLength(1);
		expect(out?.items?.more).toBe(1);
	});

	test("an old contribution has no items field", () => {
		const out = describeSystemPost("lottery_contribution", payload, ctx);
		expect(out?.title).toBe("Ana has contributed 2 items");
		expect(out && "items" in out).toBe(false);
	});
});
