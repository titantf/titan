/// <reference types="bun" />

import { describe, expect, mock, test } from "bun:test";
import type {
	CollectionItem,
	CollectionResponse,
	InventoryOwner,
	InventoryPage,
	InventoryRow,
} from "@hype/contracts/inventory";
import type { PlayerBanHistory } from "@hype/contracts/public-bans";

import type { OwnerReads } from "./inventory-model";

mock.module("@/env", () => ({
	ENV: {
		NEXT_PUBLIC_APP_URL: "https://titan.tf",
		SERVER_URL: "http://localhost",
	},
}));

const {
	bestCollected,
	bestItems,
	checklistCard,
	collectionCard,
	inventoryCard,
	inventoryDescription,
	isOpenOwner,
	loadChecklist,
	loadCollection,
	loadInventory,
	shopValue,
} = await import("./inventory-model");

const owner: InventoryOwner = {
	avatar: "https://avatars.steamstatic.com/a_full.jpg",
	isOwner: false,
	maxSlots: 300,
	name: "#ff0000Heavy",
	privateInventory: false,
	privateProfile: false,
	steamId: "76561198000000001",
};

const row = (itemId: string, over: Partial<InventoryRow> = {}) =>
	({
		count: 1,
		function: "",
		image: `/assets/${itemId}.png`,
		itemId,
		name: itemId,
		price: 0,
		quality: "Common",
		...over,
	}) as unknown as InventoryRow;

const page = (over: Partial<InventoryPage> = {}) =>
	({
		facets: {
			locked: 0,
			qualities: [
				{ count: 3, value: "Titanium" },
				{ count: 1200, value: "Common" },
			],
			tradable: 0,
			types: [],
		},
		items: [
			row("Pan", { count: 2, price: 900 }),
			row("Hat", { price: 50, quality: "Titanium" }),
		],
		owner,
		pages: 1,
		summary: { held: 0, total: 1203 },
		...over,
	}) as unknown as InventoryPage;

const slot = (itemId: string, quality: string, owned = true) =>
	({
		image: `/assets/${itemId}.png`,
		itemId,
		name: itemId,
		owned,
		quality,
	}) as unknown as CollectionItem;

const book = (over: Partial<CollectionResponse> = {}) =>
	({
		count: 214,
		owner,
		percent: 20.4,
		sections: [
			{ items: [slot("Cap", "Common"), slot("Gem", "Titanium")], total: 10 },
			{ items: [], total: 0 },
			{ items: [slot("Gem", "Titanium")], total: 3 },
			{ items: [slot("Ace", "Lost", false)], total: 2 },
		],
		total: 1050,
		view: "book",
		...over,
	}) as unknown as CollectionResponse;

const NO_BANS: PlayerBanHistory = { active: false, items: [], total: 0 };
const OPEN: OwnerReads = { bans: NO_BANS };

const banned = (ban: { allServers: boolean; status: string }) =>
	({ active: true, items: [ban], total: 1 }) as unknown as PlayerBanHistory;

/** Every way a player's items must stay out of a card. */
const CLOSED: [string, InventoryOwner, OwnerReads][] = [
	["a private inventory", { ...owner, privateInventory: true }, OPEN],
	["a private profile", { ...owner, privateProfile: true }, OPEN],
	[
		"an answer of an older API",
		{ ...owner, privateProfile: undefined } as unknown as InventoryOwner,
		OPEN,
	],
	["a failed ban read", owner, { bans: null }],
	[
		"a banned player",
		owner,
		{ bans: banned({ allServers: true, status: "active" }) },
	],
];

describe("isOpenOwner", () => {
	test("a public player, also with an old or a one-server ban", () => {
		expect(isOpenOwner(owner, OPEN)).toBe(true);
		for (const ban of [
			{ allServers: true, status: "expired" },
			{ allServers: false, status: "active" },
		]) {
			expect(isOpenOwner(owner, { bans: banned(ban) })).toBe(true);
		}
	});

	test.each(CLOSED)("%s gives no card", (_, who, reads) => {
		expect(isOpenOwner(who, reads)).toBe(false);
		expect(inventoryCard(page({ owner: who }), 1850, reads)).toBeNull();
		const theirs = book({ owner: who });
		expect(collectionCard(theirs, reads)).toBeNull();
		expect(checklistCard(theirs, page(), 1850, reads)).toBeNull();
	});
});

describe("bestItems", () => {
	test("one of each, by price, then by quality", () => {
		const rows = [
			row("a", { price: 5 }),
			row("b", { price: 9 }),
			row("b", { price: 9 }),
			row("c", { price: 5, quality: "Titanium" }),
		];
		expect(bestItems(rows).map((r) => r.itemId)).toEqual(["b", "c", "a"]);
	});

	test("never names what is inside a wrapped present", () => {
		const wrap = { at: "2026-12-01T00:00:00.000Z", by: null, self: false };
		expect(bestItems([row("gift", { price: 99, wrap })])).toEqual([]);
	});

	test("fills the grid and no more", () => {
		const rows = Array.from({ length: 20 }, (_, i) => row(`item ${i}`));
		expect(bestItems(rows)).toHaveLength(9);
	});
});

describe("shopValue", () => {
	const wrap = { at: "2026-12-01T00:00:00.000Z", by: null, self: false };

	test("adds up every stack, without presents and gem prices", () => {
		expect(shopValue([page()])).toBe(1850);
		const rows = [
			row("Pass", { function: "Item_GiftPlus", price: 5000 }),
			row("gift", { price: 700, wrap }),
			row("Hat", { price: 50 }),
		];
		expect(shopValue([page({ items: rows })])).toBe(50);
	});

	test("is not said when a part of it is unknown", () => {
		expect(shopValue([page({ pages: 2 })])).toBeNull();
		expect(shopValue([page({ pages: 2 }), null])).toBeNull();
		expect(shopValue([page({ pages: 2 }), page({ pages: 2 })])).toBe(3700);
	});

	test("needs no more pages after an item without a price", () => {
		const items = [row("Hat", { price: 50 }), row("Medal")];
		expect(shopValue([page({ items, pages: 9 })])).toBe(50);
	});

	test("is left out at 0", () => {
		expect(shopValue([page({ items: [row("Medal")] })])).toBeNull();
	});
});

describe("bestCollected", () => {
	test("one of each owned item, the rarest first", () => {
		expect(bestCollected(book()).map((item) => item.itemId)).toEqual([
			"Gem",
			"Cap",
		]);
	});
});

describe("inventoryCard", () => {
	test("shows the player, their best items and the figures", () => {
		const card = inventoryCard(page(), 1850, OPEN);
		expect(card).toMatchObject({
			alt: "Heavy's inventory on titan.tf: 1,203 items worth $18.50 in the shop, the best are Pan and Hat",
			facts: [
				{ label: "Items", value: "1,203" },
				{ label: "Shop value", value: "$18.50" },
				{ label: "Titanium", value: "3" },
			],
			person: { avatar: owner.avatar, name: "Heavy" },
			text: "Best items: Pan and Hat.",
		});
		expect(card?.art).toMatchObject({
			items: [{ src: "/assets/Pan.png" }, { src: "/assets/Hat.png" }],
			kind: "items",
		});
	});

	test("names each different item once, and none without a name", () => {
		const items = [
			row("a", { name: "#ff0000", price: 9 }),
			row("b", { name: "Chest", price: 8 }),
			row("c", { name: "Chest", price: 7 }),
			row("d", { name: "Pan", price: 6 }),
		];
		expect(inventoryCard(page({ items }), null, OPEN)?.text).toBe(
			"Best items: Chest and Pan."
		);
	});

	test("leaves out a value nobody knows", () => {
		expect(inventoryCard(page(), null, OPEN)).toMatchObject({
			alt: "Heavy's inventory on titan.tf: 1,203 items, the best are Pan and Hat",
			facts: [
				{ label: "Items", value: "1,203" },
				{ label: "Titanium", value: "3" },
				{ label: "Common", value: "1,200" },
			],
		});
	});

	test("an empty one shows the avatar", () => {
		const empty = page({ items: [], summary: { held: 0, total: 0 } });
		expect(inventoryCard(empty, null, OPEN)?.art.kind).toBe("avatar");
	});
});

describe("collectionCard", () => {
	test("shows how much of the book the player has", () => {
		expect(collectionCard(book(), OPEN)).toMatchObject({
			alt: "Heavy's collection book on titan.tf: 214 of 1,050 items (20%)",
			art: {
				items: [{ src: "/assets/Gem.png" }, { src: "/assets/Cap.png" }],
				kind: "items",
			},
			facts: [
				{ label: "Collected", value: "214" },
				{ label: "Complete", value: "20%" },
				{ label: "Sets", value: "3" },
			],
			text: "214 of 1,050 items collected.",
		});
	});
});

describe("checklistCard", () => {
	test("shows what the player owns now and its value", () => {
		const list = book({ view: "checklist" });
		expect(checklistCard(list, page(), 1850, OPEN)).toMatchObject({
			alt: "Heavy's collection checklist on titan.tf: owns 214 of 1,050 items (20%)",
			art: {
				items: [{ src: "/assets/Pan.png" }, { src: "/assets/Hat.png" }],
				kind: "items",
			},
			facts: [
				{ label: "Owned", value: "214" },
				{ label: "Complete", value: "20%" },
				{ label: "Shop value", value: "$18.50" },
			],
		});
	});
});

describe("inventoryDescription", () => {
	test("names the player, the count and the rarest qualities", () => {
		expect(inventoryDescription(page())).toBe(
			"Heavy's inventory on titan.tf: 1,203 items, among them 3 Titanium and 1,200 Common."
		);
		expect(inventoryDescription(page({ facets: undefined }))).toBe(
			"Heavy's inventory on titan.tf: 1,203 items."
		);
	});
});

describe("the segments that have no card", () => {
	test("are answered without a read", async () => {
		const cards = await Promise.all(
			[undefined, "", "me", "%E0%A4%A", "x".repeat(65)].flatMap((segment) => [
				loadInventory(segment),
				loadCollection(segment),
				loadChecklist(segment),
			])
		);
		expect(cards.filter(Boolean)).toEqual([]);
	});
});
