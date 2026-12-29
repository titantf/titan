/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	BRED_VIA,
	type HistoryEvent,
	type HistoryPlayer,
	ITEM_EVENTS,
	ITEM_ORIGINS,
	PRIVATE_PLAYER_NAME,
	TITLE_MOVE_VIA,
} from "@hype/contracts/item-history";

import {
	EVENT_KINDS,
	type EventFacts,
	eventKind,
	eventParts,
	partsToText,
} from "./event-text";

const player = (name: string): HistoryPlayer => ({
	avatar: "",
	name,
	nameColor: "",
	private: false,
	steamId: "76561198000000001",
});
const masked: HistoryPlayer = {
	avatar: "",
	name: PRIVATE_PLAYER_NAME,
	nameColor: "",
	private: true,
	steamId: null,
};
const chest = {
	id: "c",
	image: "",
	name: "Supply Chest",
	quality: "Rare",
	type: "Chest",
};

const entry = (facts: Partial<HistoryEvent>): HistoryEvent => ({
	actor: null,
	at: "2026-12-01T00:00:00.000Z",
	event: "created",
	from: null,
	id: "e",
	origin: null,
	price: null,
	quantity: 1,
	recorded: true,
	seq: 0,
	source: null,
	staff: null,
	to: null,
	via: null,
	...facts,
});

const text = (facts: Partial<HistoryEvent>) =>
	partsToText(eventParts(entry(facts)));

describe("item history wording", () => {
	test("every event and every origin has its own sentence", () => {
		for (const event of ITEM_EVENTS) {
			if (event !== "created") {
				expect(Object.keys(EVENT_KINDS)).toContain(event);
			}
		}
		for (const origin of ITEM_ORIGINS) {
			expect(Object.keys(EVENT_KINDS)).toContain(`created:${origin}`);
		}
	});

	test("how a copy came to exist", () => {
		expect(text({ origin: "chest", source: chest, to: player("Dana") })).toBe(
			"Unboxed from Supply Chest by Dana"
		);
		expect(text({ origin: "shop", to: player("Dana") })).toBe(
			"Bought in the shop by Dana"
		);
		expect(
			text({ actor: player("Eli"), origin: "gift", to: player("Dana") })
		).toBe("Bought in the shop by Eli as a gift for Dana");
		expect(text({ origin: "drop", to: player("Dana") })).toBe(
			"Dropped in game for Dana"
		);
		expect(text({ origin: "craft", to: player("Dana"), via: BRED_VIA })).toBe(
			"Hatched from the egg of two pets by Dana"
		);
		expect(text({ origin: "craft", to: player("Dana") })).toBe(
			"Crafted by Dana"
		);
	});

	// #4851: nobody bought these, and none of them was a trade or a game.
	test("a gift says how it was given", () => {
		const actor = player("Eli");
		const to = player("Dana");
		const made = (via: string) => text({ actor, origin: "gift", to, via });
		expect(made("basket-of-eggs")).toBe(
			"Gifted by Eli to Dana from a Basket of Eggs"
		);
		expect(made("stack-of-chests")).toBe(
			"Gifted by Eli to Dana from a Stack of Chests"
		);
		expect(made("giftapult")).toBe("Gifted by Eli to Dana with a Giftapult");
		expect(made("gift_wrap")).toBe("Gifted by Eli to Dana in Gift Wrap");
		expect(made("supply")).toBe("Bought in the shop by Eli as a gift for Dana");

		const sent = (via: string) =>
			text({ event: "traded", from: actor, to, via });
		expect(sent("birthdaygift")).toBe(
			"Gifted by Eli to Dana for their birthday"
		);
		expect(sent("secretsanta")).toBe("Gifted by Eli to Dana for Secret Santa");
		expect(text({ event: "locked", via: "birthdaygift" })).toBe(
			"Held by a birthday gift"
		);
		expect(text({ event: "unlocked", via: "secretsanta" })).toBe(
			"Released by a Secret Santa gift to its owner"
		);
	});

	test("a copy older than the log says so, whatever its origin field holds", () => {
		const first = entry({
			origin: "unknown",
			recorded: false,
			to: player("Dana"),
		});
		expect(eventKind(first).label).toBe("First seen");
		expect(partsToText(eventParts(first))).toBe(
			"Owned by Dana since at least this date. Earlier history was not recorded."
		);
	});

	test("market steps carry the price, trades and bundles never do", () => {
		const from = player("Dana");
		const to = player("Eli");
		expect(text({ event: "listed", from, price: 410, via: "listing" })).toBe(
			"Listed on the market for $4.10 credits by Dana"
		);
		expect(text({ event: "sold", from, price: 410, to, via: "listing" })).toBe(
			"Sold to Eli by Dana for $4.10 credits"
		);
		expect(text({ event: "unlisted", via: "listing" })).toBe(
			"Taken off the market"
		);
		expect(text({ event: "sold", from, to, via: "mysterybox" })).toBe(
			"Sold to Eli by Dana in a bundle"
		);
		// A trade entry that somehow carried a price still shows none.
		expect(text({ event: "traded", from, price: 999, to })).toBe(
			"Traded from Dana to Eli"
		);
	});

	test("games, the bank and the ends", () => {
		const from = player("Dana");
		const to = player("Eli");
		expect(text({ event: "won", from, to, via: "coinflip" })).toBe(
			"Won by Eli from Dana in a coinflip"
		);
		expect(text({ event: "won", from, to, via: "safe" })).toBe(
			"Won by Eli from Dana in Break the Safe"
		);
		expect(text({ event: "banked" })).toBe("Moved to the bank");
		expect(text({ event: "unbanked" })).toBe("Taken out of the bank");
		expect(text({ event: "unbanked", via: "bank-retired" })).toBe(
			"Moved back to the inventory when the bank was retired"
		);
		expect(text({ event: "locked", via: "giveaway" })).toBe(
			"Held by a giveaway"
		);
		expect(text({ event: "used", from, via: "opened" })).toBe("Opened by Dana");
		expect(text({ event: "destroyed", from, via: "shop-sell" })).toBe(
			"Sold back to the shop by Dana"
		);
		expect(text({ event: "used", from, via: "combine" })).toBe(
			"Combined into another copy by Dana"
		);
		expect(text({ event: "destroyed", from, via: "deleted" })).toBe(
			"Deleted by Dana"
		);
		expect(text({ event: "destroyed", from, via: "worn-out" })).toBe(
			"Worn out in Mann vs. Machine by Dana"
		);
		expect(text({ actor: from, event: "broken", via: "worn-out" })).toBe(
			"Broke in the hands of Dana"
		);
		expect(text({ event: "broken", via: "restored" })).toBe(
			"Put back in the inventory as a broken weapon"
		);
		expect(text({ event: "revoked", from, via: "title" })).toBe(
			"Taken back from Dana by the site"
		);
		expect(text({ event: "revoked", from, via: "hunt-return" })).toBe(
			"Went back into play in The Hunt"
		);
	});

	test("upgrades: the same copy with its owner", () => {
		const from = player("Dana");
		expect(text({ event: "enchanted", from })).toBe(
			"Enchanted to the next rarity by Dana"
		);
		expect(text({ event: "combined", from })).toBe(
			"Combined with duplicates by Dana"
		);
	});

	test("a title's one item: to the next holder, back to the last, moved", () => {
		const from = player("Dana");
		const to = player("Eli");
		expect(text({ event: "traded", from, to, via: TITLE_MOVE_VIA })).toBe(
			"The title went from Dana to Eli"
		);
		expect(text({ event: "unlocked", via: TITLE_MOVE_VIA })).toBe(
			"The site put the title back in its holder's inventory"
		);
		expect(text({ event: "revoked", from, via: "title-history" })).toBe(
			"The title went on as one item that lists all its owners"
		);
	});

	test("an unknown detail falls back to the event's plain sentence", () => {
		expect(text({ event: "used", via: "something-new" })).toBe("Used");
		expect(text({ event: "destroyed", via: "something-new" })).toBe(
			"Destroyed"
		);
		expect(
			text({ origin: "not-an-origin" as HistoryEvent["origin"] })
		).toContain("First seen");
	});

	test("a private player is named as the API masks them, a missing one as unknown", () => {
		expect(text({ event: "traded", from: masked, to: player("Eli") })).toBe(
			`Traded from ${PRIVATE_PLAYER_NAME} to Eli`
		);
		expect(text({ event: "traded", to: player("Eli") })).toBe(
			"Traded from an unknown player to Eli"
		);
	});

	test("an old stack says how many it holds", () => {
		expect(text({ event: "banked", quantity: 5 })).toBe(
			"Moved to the bank (a stack of 5)"
		);
	});

	test("a recent movement row reads like the history entry", () => {
		const move: EventFacts = {
			event: "sold",
			from: player("Dana"),
			price: 250,
			to: player("Eli"),
			via: "listing",
		};
		expect(partsToText(eventParts(move))).toBe(
			"Sold to Eli by Dana for $2.50 credits"
		);
	});
});
