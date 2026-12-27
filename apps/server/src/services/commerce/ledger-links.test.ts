// Ledger links: every entry points at a page that exists for the reader, and
// an entry with no such page has no link.
import { describe, expect, test } from "bun:test";
import { mongoose } from "@hype/db";

import { type LinkFacts, ledgerHref, NO_FACTS } from "./ledger-links";
import type { LedgerRow } from "./ledger-text";

const oid = () => new mongoose.Types.ObjectId();
const owner = oid();

const row = (over: Partial<LedgerRow>): LedgerRow => ({
	_id: oid(),
	balanceAfter: 100,
	createdAt: new Date("2026-12-01T00:00:00Z"),
	currency: "credits",
	delta: 10,
	reason: "something.new",
	userId: owner,
	...over,
});

const facts = (over: Partial<LinkFacts>): LinkFacts => ({
	...NO_FACTS,
	...over,
});

describe("ledgerHref", () => {
	test("an entry with nothing to show has no link", () => {
		expect(ledgerHref(row({}), NO_FACTS, "self")).toBeNull();
		expect(ledgerHref(row({}), NO_FACTS, "staff")).toBeNull();
		expect(
			ledgerHref(row({ reason: "admin", refType: "Staff" }), NO_FACTS, "self")
		).toBeNull();
	});

	test("exchange orders open the order search, or the staff order page", () => {
		const id = String(oid());
		const entry = row({
			reason: "exchange.order",
			refId: id,
			refType: "ExchangeOrder",
		});
		const known = facts({ orderNumbers: new Map([[id, 1042]]) });
		expect(ledgerHref(entry, known, "self")).toBe("/orders?q=%231042");
		// Pending or numberless orders: the Orders page itself.
		const pending = facts({ orderNumbers: new Map([[id, null]]) });
		expect(ledgerHref(entry, pending, "self")).toBe("/orders");
		expect(ledgerHref(entry, known, "staff")).toBe(
			`/admin/commerce/orders/${String(owner)}`
		);
	});

	test("buy orders open the tab they are on", () => {
		const id = String(oid());
		const at = (reason: string, open: boolean) =>
			ledgerHref(
				row({ reason, refId: id, refType: "MarketBuyOrder" }),
				facts({ openBuyOrders: new Set(open ? [id] : []) }),
				"self"
			);
		expect(at("market.buyorder.place", true)).toBe("/market/orders");
		expect(at("market.buyorder.place", false)).toBe("/market/orders/closed");
		expect(at("market.buyorder.fill", false)).toBe("/market/orders/sold");
		expect(at("market.buyorder.cancel", false)).toBe("/market/orders/closed");
	});

	test("items, listings and votes link to their public pages", () => {
		const rowId = String(oid());
		const item = row({
			meta: { serial: 77 },
			refId: rowId,
			refType: "InventoryItem",
		});
		expect(ledgerHref(item, NO_FACTS, "staff")).toBe("/item/77");
		const live = row({ refId: rowId, refType: "InventoryItem" });
		expect(ledgerHref(live, NO_FACTS, "self")).toBeNull();
		expect(
			ledgerHref(live, facts({ rowSerials: new Map([[rowId, 5]]) }), "self")
		).toBe("/item/5");
		const listing = String(oid());
		const storeItem = String(oid());
		expect(
			ledgerHref(
				row({ refId: listing, refType: "MarketListing" }),
				facts({ listingItems: new Map([[listing, storeItem]]) }),
				"self"
			)
		).toBe(`/market/${storeItem}`);
		const vote = String(oid());
		expect(
			ledgerHref(row({ refId: vote, refType: "Vote" }), NO_FACTS, "self")
		).toBe(`/forum/votes/${vote}`);
		expect(
			ledgerHref(row({ refId: "x", refType: "Vote" }), NO_FACTS, "self")
		).toBeNull();
	});

	test("the fee of an event links to the event", () => {
		const event = String(oid());
		const paid = row({
			currency: "gems",
			reason: "event.create",
			refId: event,
			refType: "Event",
		});
		expect(ledgerHref(paid, NO_FACTS, "self")).toBe(`/events/${event}`);
		expect(ledgerHref(paid, NO_FACTS, "staff")).toBe(`/events/${event}`);
	});

	test("game rewards link to a listed server, quests to the quest page", () => {
		const event = String(oid());
		const server = String(oid());
		const known = facts({ servers: new Map([[event, server]]) });
		const won = row({
			currency: "xp",
			reason: "game:roundWon",
			refId: event,
			refType: "GameEvent",
		});
		expect(ledgerHref(won, known, "self")).toBe(`/servers/${server}`);
		expect(ledgerHref(won, NO_FACTS, "self")).toBeNull();
		const quest = row({
			reason: "game:quests.complete",
			refId: event,
			refType: "GameEvent",
		});
		expect(ledgerHref(quest, known, "self")).toBe("/contracts/daily");
		// The quest page is the player's own: staff get no link there.
		expect(ledgerHref(quest, known, "staff")).toBeNull();
	});

	test("own arcade and progression pages are for the player only", () => {
		const harvest = row({
			currency: "xp",
			reason: "farm.harvest",
			refId: String(oid()),
			refType: "FarmHarvest",
		});
		expect(ledgerHref(harvest, NO_FACTS, "self")).toBe("/arcade/farm");
		expect(ledgerHref(harvest, NO_FACTS, "staff")).toBeNull();
		const book = row({
			currency: "xp",
			reason: "inventory.collection",
			refId: String(oid()),
			refType: "InventoryItem",
		});
		expect(ledgerHref(book, NO_FACTS, "self")).toBe("/collection");
		expect(
			ledgerHref(row({ reason: "site:challenges.weekly" }), NO_FACTS, "staff")
		).toBe("/contracts/campaign");
	});
});
