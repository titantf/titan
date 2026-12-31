/// <reference types="bun" />
// The end of a live trade says what arrived and where it is (#5856). Credits
// and gems are not in the inventory, and a gift brings nothing back.
import { expect, test } from "bun:test";
import { createTrade } from "@hype/contracts/live-trade-rules";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { itemsArrived, TradeDone } from "./trade-ending";
import type { LiveTradeSession, TradePlayer } from "./types";

const player = (name: string): TradePlayer => ({
	avatar: "",
	joinedAt: new Date(0).toISOString(),
	legacyId: null,
	name,
	nameColor: "",
	steamId: "",
	tradesCompleted: 0,
	userId: name,
});

const session: LiveTradeSession = {
	balance: { credits: 0, gems: 0 },
	inventory: [],
	items: {},
	players: { blu: player("Ada"), red: player("Bob") },
	ref: "K7QX",
	taxPercent: 0,
	you: "red",
};

/** The page after Ada gave this many credits, and Bob (the viewer) gems. */
const done = (credits: number) => {
	const trade = createTrade(0);
	trade.phase = "completed";
	trade.sides.blu.credits = credits;
	trade.sides.red.gems = 5;
	return renderWithSwitches(
		<TradeDone session={session} trade={trade} />,
		null
	);
};

test("a trade that brought nothing does not say it is in the inventory", () => {
	const html = done(0);
	expect(html).toContain("You got nothing from");
	expect(html).toContain("K7QX");
	expect(html).not.toContain("in your inventory now");
});

test("credits are not said to be in the inventory", () => {
	const html = done(500);
	expect(html).not.toContain("You got nothing from");
	expect(html).not.toContain("in your inventory now");
});

test("items that arrived are in the inventory", () => {
	expect(itemsArrived(0)).toBe("");
	expect(itemsArrived(1)).toBe(" The item is in your inventory now.");
	expect(itemsArrived(3)).toBe(" The items are in your inventory now.");
});
