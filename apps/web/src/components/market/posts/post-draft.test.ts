/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import type { InventoryEntry, MarketItem } from "../types";
import {
	boardParams,
	boardUrl,
	filtersFromSearch,
	hasFilters,
	NO_FILTERS,
} from "./board-query";
import {
	centsOf,
	draftErrors,
	draftFromPost,
	draftToBody,
	draftToPreview,
	EMPTY_DRAFT,
	fullItems,
	gemsOf,
	type PostDraft,
	startDraft,
	wantCount,
	withoutGone,
} from "./post-draft";
import type { TradePostUser } from "./types";

const ITEM_ID = "64b000000000000000000001";
const INV_ID = "64b0000000000000000000a1";

const item = (id: string, name: string): MarketItem => ({
	description: "",
	id,
	image: "",
	legacyId: null,
	name,
	price: 1000,
	quality: "Rare",
	type: "Hat",
});

const user: TradePostUser = {
	avatar: "",
	flair: null,
	legacyId: null,
	level: 3,
	name: "Poster",
	nameColor: "",
	steamId: "76561198000000001",
	userId: "64b0000000000000000000ff",
	username: null,
};

const draft = (over: Partial<PostDraft> = {}): PostDraft => ({
	...EMPTY_DRAFT,
	...over,
});

describe("amounts", () => {
	test("credits are dollars with at most two decimals; gems are whole numbers", () => {
		expect(centsOf("")).toBe(0);
		expect(centsOf("12.5")).toBe(1250);
		expect(centsOf("1e3")).toBeNull();
		expect(centsOf("abc")).toBeNull();
		expect(gemsOf("")).toBe(0);
		expect(gemsOf("250")).toBe(250);
		expect(gemsOf("250.")).toBe(250);
		expect(gemsOf("2.5")).toBeNull();
		expect(gemsOf("-1")).toBeNull();
	});
});

describe("draft → request body", () => {
	test("sends items, amounts as typed and one want per kind", () => {
		const body = draftToBody(
			draft({
				hasCredits: " 12.50 ",
				hasGems: "40",
				hasItems: [INV_ID],
				notes: "  clean  ",
				wantCredits: "3",
				wantGems: "500",
				wantItems: [item(ITEM_ID, "Key")],
			})
		);
		expect(body).toEqual({
			allowOffers: true,
			hasCredits: "12.50",
			hasGems: 40,
			hasItems: [INV_ID],
			notes: "clean",
			wants: [
				{ itemId: ITEM_ID, kind: "item" },
				{ amount: "3", kind: "credits" },
				{ amount: 500, kind: "gems" },
				{ kind: "offers" },
			],
		});
	});

	test("an empty draft wants only offers and has nothing", () => {
		expect(draftToBody(EMPTY_DRAFT)).toEqual({
			allowOffers: true,
			hasCredits: 0,
			hasGems: 0,
			hasItems: [],
			notes: "",
			wants: [{ kind: "offers" }],
		});
		expect(wantCount(EMPTY_DRAFT)).toBe(1);
	});
});

describe("items that left the inventory", () => {
	test("a sold item leaves the draft, the rest stays as typed", () => {
		const typed = draft({ hasItems: ["sold", INV_ID], notes: "new text" });
		const kept = withoutGone(typed, new Set([INV_ID]));
		expect(kept).toEqual({ ...typed, hasItems: [INV_ID] });
		expect(draftToBody(kept).hasItems).toEqual([INV_ID]);
	});

	test("an edited post says itself which of its items are gone", () => {
		const post = draftToPreview(
			draft({ hasItems: ["sold", INV_ID] }),
			new Map(),
			user
		);
		post.has.items = post.has.items.map((entry) => ({
			...entry,
			gone: entry.inventoryItemId === "sold",
		}));
		const typed = draft({ hasItems: ["sold", INV_ID, "new", "new-sold"] });
		expect(withoutGone(typed, new Set(["new"]), post).hasItems).toEqual([
			INV_ID,
			"new",
		]);
	});
});

describe("draft errors", () => {
	const rich = { credits: 5000, gems: 100 };

	test("needs something on each side", () => {
		const errors = draftErrors(draft({ wantOffers: false }), rich);
		expect(errors.has).toContain("Pick at least one item");
		expect(errors.wants).toContain("Add something you want");
		expect(draftErrors(draft({ hasGems: "5" }), rich)).toMatchObject({
			has: null,
			wants: null,
		});
	});

	test("amounts must be valid and within the balance on the Has side only", () => {
		const errors = draftErrors(
			draft({
				hasCredits: "50.01",
				hasGems: "x",
				wantCredits: "999999",
				wantGems: "1000000000",
			}),
			rich
		);
		expect(errors.hasCredits).toContain("more credits than you have");
		expect(errors.hasGems).toContain("whole number");
		// Wanting more than you own is fine; the post limit still applies.
		expect(errors.wantCredits).toContain("above the limit");
		expect(errors.wantGems).toContain("above the limit");
		expect(
			draftErrors(draft({ wantCredits: "99999" }), rich).wantCredits
		).toBeNull();
	});

	test("credits on one side and gems on the other are refused", () => {
		const gemsForCredits = draftErrors(
			draft({ hasGems: "5", wantCredits: "2.50" }),
			rich
		);
		expect(gemsForCredits.wantCredits).toContain("can't be traded");
		expect(gemsForCredits.wantGems).toBeNull();
		const creditsForGems = draftErrors(
			draft({ hasCredits: "2.50", wantGems: "5" }),
			rich
		);
		expect(creditsForGems.wantGems).toContain("can't be traded");
		expect(creditsForGems.wantCredits).toBeNull();
		// Items for either currency, and gems for gems, are fine.
		const fine = draftErrors(
			draft({ hasGems: "5", hasItems: [INV_ID], wantGems: "9" }),
			rich
		);
		expect(fine.wantCredits).toBeNull();
		expect(fine.wantGems).toBeNull();
	});

	test("at most 16 items and 16 wants, 500 characters of notes", () => {
		const many = Array.from({ length: 17 }, (_, i) =>
			item(`64b0000000000000000001${String(i).padStart(2, "0")}`, `Hat ${i}`)
		);
		const errors = draftErrors(
			draft({
				hasItems: many.map((m) => m.id),
				notes: "x".repeat(501),
				wantItems: many,
			}),
			rich
		);
		expect(errors.has).toContain("at most 16 items");
		expect(errors.wants).toContain("at most 16 things");
		expect(errors.notes).toContain("at most 500 characters");
	});
});

describe("preview and edit", () => {
	test("the preview is the card the post will be", () => {
		const entry: InventoryEntry = {
			favourite: false,
			inventoryItemId: INV_ID,
			item: item("64b000000000000000000002", "Cool Hat"),
		};
		const preview = draftToPreview(
			draft({ hasItems: [INV_ID], wantCredits: "2.50", wantOffers: false }),
			new Map([[INV_ID, entry]]),
			user
		);
		expect(preview.has.items).toEqual([
			{ gone: false, inventoryItemId: INV_ID, item: entry.item },
		]);
		expect(preview.wants).toEqual([
			{ amount: 250, item: null, kind: "credits" },
		]);
		expect(preview).toMatchObject({ isOwner: true, status: "open", user });
	});

	test("a post for the guild says so in the body, the preview and the edit (#6340)", () => {
		const typed = draft({ guildOnly: true, hasItems: [INV_ID] });
		expect(draftToBody(typed).guildOnly).toBe(true);
		expect(draftToBody(draft())).not.toHaveProperty("guildOnly");
		const preview = draftToPreview(typed, new Map(), user);
		expect(preview.guildOnly).toBe(true);
		expect(draftFromPost(preview).guildOnly).toBe(true);
	});

	test("a switched off feed is sent, a switched on one is the default", () => {
		const wanted = { wantOffers: true };
		expect(draftToBody(draft(wanted))).not.toHaveProperty("shareToFeed");
		expect(
			draftToBody(draft({ ...wanted, shareToFeed: false })).shareToFeed
		).toBe(false);
	});

	test("editing starts from the post and drops items that left the inventory", () => {
		const preview = draftToPreview(
			draft({
				hasGems: "7",
				hasItems: [INV_ID, "64b0000000000000000000a2"],
				notes: "note",
				wantGems: "9",
				wantItems: [item(ITEM_ID, "Key")],
			}),
			new Map(),
			user
		);
		const [first, second] = preview.has.items;
		const post = {
			...preview,
			has: {
				...preview.has,
				items: [first, { ...second, gone: true }],
			},
		} as typeof preview;
		expect(draftFromPost(post)).toEqual({
			allowOffers: true,
			guildOnly: false,
			hasCredits: "",
			hasGems: "7",
			hasItems: [INV_ID],
			notes: "note",
			shareToFeed: true,
			wantCredits: "",
			wantGems: "9",
			wantItems: [item(ITEM_ID, "Key")],
			wantOffers: true,
		});
	});
});

describe("board filters and the address", () => {
	test("round trip: address → filters → API query and address", () => {
		const filters = filtersFromSearch(
			{
				fulfil: "1",
				has: ITEM_ID,
				hasName: "Rare Cool Hat",
				q: "hat",
				quality: "Rare",
				sort: "newest",
				user: "76561198000000001",
				wants: "not-an-id",
			},
			true
		);
		expect(filters).toMatchObject({
			fulfil: true,
			has: { id: ITEM_ID, label: "Rare Cool Hat" },
			q: "hat",
			quality: "Rare",
			sort: "newest",
			user: { id: "76561198000000001", label: "this player" },
			wants: null,
		});
		expect(boardParams(filters)).toEqual({
			fulfil: "1",
			has: ITEM_ID,
			q: "hat",
			quality: "Rare",
			sort: "newest",
			user: "76561198000000001",
		});
		expect(boardUrl(filters)).toContain("hasName=Rare+Cool+Hat");
		expect(hasFilters(filters)).toBe(true);
	});

	test("signed out never asks for 'posts I can fulfil'; no filters is the plain board", () => {
		expect(filtersFromSearch({ fulfil: "1" }, false).fulfil).toBe(false);
		expect(boardParams(NO_FILTERS)).toEqual({});
		expect(boardUrl(NO_FILTERS)).toBe("/outpost?kind=titan");
		expect(hasFilters(NO_FILTERS)).toBe(false);
	});
});

describe("a new form", () => {
	test("starts with the item and the audience its link names", () => {
		expect(startDraft(undefined, undefined, false)).toEqual(EMPTY_DRAFT);
		expect(startDraft(undefined, INV_ID, true)).toEqual(
			draft({ guildOnly: true, hasItems: [INV_ID] })
		);
	});

	test("an item on the most posts allowed is full; without the numbers none is", () => {
		const usage = {
			itemUse: [
				{ inventoryItemId: INV_ID, posts: 3 },
				{ inventoryItemId: ITEM_ID, posts: 2 },
			],
			maxPostsPerItem: 3,
		};
		expect([...fullItems(usage, undefined)]).toEqual([INV_ID]);
		expect(fullItems(undefined, undefined).size).toBe(0);
	});
});
