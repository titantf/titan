/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { dealt, must, open, refused, T0 } from "./trade-fixtures";
import type { TradeAction, TradeState } from "./trade-machine";
import {
	allowed,
	createTrade,
	INVITE_TTL_MS,
	LIVE_TRADE_MAX_ITEMS,
} from "./trade-machine";

describe("invite", () => {
	test("only the invited player (BLU) can accept or decline", () => {
		const s = createTrade(T0);
		expect(refused(s, { seat: "red", type: "accept" }, T0)).toBe("not_allowed");
		expect(must(s, { seat: "blu", type: "accept" }, T0).phase).toBe("open");
		const declined = must(s, { seat: "blu", type: "decline" }, T0);
		expect(declined.end).toMatchObject({ by: "blu", reason: "declined" });
	});

	test("expires after a minute, and the inviter can cancel it", () => {
		const s = createTrade(T0);
		const before = must(s, { type: "tick" }, T0 + INVITE_TTL_MS - 1);
		expect(before.phase).toBe("invited");
		const after = must(s, { type: "tick" }, T0 + INVITE_TTL_MS);
		expect(after.end?.reason).toBe("invite_expired");
		expect(must(s, { seat: "red", type: "cancel" }, T0).end).toMatchObject({
			by: "red",
			reason: "cancelled",
		});
	});

	test("nothing can be put down before the invite is accepted", () => {
		const add: TradeAction = { itemId: "r1", seat: "red", type: "add_item" };
		expect(refused(createTrade(T0), add, T0)).toBe("wrong_phase");
	});
});

describe("who can put what on the table", () => {
	test("only your own, tradable items, once, up to the limit", () => {
		const s = open();
		const add = (itemId: string, seat: "red" | "blu"): TradeAction => ({
			itemId,
			seat,
			type: "add_item",
		});
		expect(refused(s, add("b1", "red"), T0)).toBe("not_owner");
		expect(refused(s, add("nope", "red"), T0)).toBe("not_owner");
		expect(refused(s, add("medal", "red"), T0)).toBe("not_tradable");
		const one = must(s, add("r1", "red"), T0);
		expect(refused(one, add("r1", "red"), T0)).toBe("already_on_table");
		const full: TradeState = {
			...s,
			sides: {
				...s.sides,
				red: {
					...s.sides.red,
					items: Array.from(
						{ length: LIVE_TRADE_MAX_ITEMS },
						(_, i) => `x${i}`
					),
				},
			},
		};
		expect(refused(full, add("r1", "red"), T0)).toBe("side_full");
	});

	test("credits and gems: whole, not negative, not above the balance", () => {
		const s = open();
		const credits = (amount: number): TradeAction => ({
			amount,
			seat: "blu",
			type: "set_credits",
		});
		expect(refused(s, credits(901), T0)).toBe("not_enough_credits");
		expect(refused(s, credits(-1), T0)).toBe("bad_amount");
		expect(refused(s, credits(1.5), T0)).toBe("bad_amount");
		expect(must(s, credits(900), T0).sides.blu.credits).toBe(900);
		const gems: TradeAction = { amount: 16, seat: "blu", type: "set_gems" };
		expect(refused(s, gems, T0)).toBe("not_enough_gems");
	});

	test("a player cannot take the other side's item off", () => {
		const remove: TradeAction = {
			itemId: "b1",
			seat: "red",
			type: "remove_item",
		};
		expect(refused(dealt(), remove, T0)).toBe("not_on_table");
	});
});

describe("Ready", () => {
	test("an empty trade cannot be made ready", () => {
		const s = open();
		expect(allowed(s, "red", T0).ready).toBe(false);
		const ready: TradeAction = {
			seat: "red",
			type: "ready",
			version: s.version,
		};
		expect(refused(s, ready, T0)).toBe("empty_trade");
	});

	test("Ready names the table version the player saw", () => {
		const s = dealt();
		const stale: TradeAction = {
			seat: "red",
			type: "ready",
			version: s.version - 1,
		};
		expect(refused(s, stale, T0)).toBe("stale_version");
	});

	test("Ready remembers the other side as it was", () => {
		const s = dealt();
		const ready = must(
			s,
			{ seat: "red", type: "ready", version: s.version },
			T0
		);
		expect(ready.sides.red.sawAtReady).toEqual({
			credits: 0,
			gems: 0,
			items: ["b1"],
		});
		expect(ready.phase).toBe("open");
	});

	test.each<[string, TradeAction]>([
		[
			"the other side adds an item",
			{ itemId: "b2", seat: "blu", type: "add_item" },
		],
		[
			"the other side removes an item",
			{ itemId: "b1", seat: "blu", type: "remove_item" },
		],
		[
			"the other side changes credits",
			{ amount: 100, seat: "blu", type: "set_credits" },
		],
		[
			"the other side changes gems",
			{ amount: 5, seat: "blu", type: "set_gems" },
		],
		[
			"the ready player changes their own side",
			{ itemId: "r2", seat: "red", type: "add_item" },
		],
		["an item leaves an inventory", { itemId: "b1", type: "item_unavailable" }],
	])("is cleared for BOTH when %s", (_name, change) => {
		let s = dealt();
		s = must(s, { seat: "red", type: "ready", version: s.version }, T0);
		s = must(s, { seat: "blu", type: "ready", version: s.version }, T0);
		expect(s.phase).toBe("review");
		const { version } = s;
		const after = must(s, change, T0 + 1000);
		// "item_unavailable" in review ends the trade instead (tested below).
		if (change.type === "item_unavailable") {
			expect(after.phase).toBe("ended");
			return;
		}
		expect(after.phase).toBe("open");
		expect(after.reviewAt).toBeNull();
		expect(after.sides.red.ready).toBe(false);
		expect(after.sides.blu.ready).toBe(false);
		expect(after.version).toBe(version + 1);
		expect(after.events.at(-1)).toMatchObject({
			kind: "ready_cleared",
			wasReady: ["red", "blu"],
		});
		// What red saw at Ready is kept, to show what changed since.
		expect(after.sides.red.sawAtReady?.items).toEqual(["b1"]);
	});

	test("is not cleared by chat, presence or setting the same amount", () => {
		let s = dealt();
		s = must(s, { seat: "red", type: "ready", version: s.version }, T0);
		const { version } = s;
		s = must(s, { seat: "blu", type: "activity" }, T0);
		s = must(s, { presence: "typing", seat: "blu", type: "presence" }, T0);
		s = must(s, { amount: 0, seat: "blu", type: "set_credits" }, T0);
		expect(s.sides.red.ready).toBe(true);
		expect(s.version).toBe(version);
	});

	test("stepping back takes only your own Ready", () => {
		let s = dealt();
		s = must(s, { seat: "red", type: "ready", version: s.version }, T0);
		s = must(s, { seat: "blu", type: "ready", version: s.version }, T0);
		s = must(s, { seat: "red", type: "unready" }, T0);
		expect(s.phase).toBe("open");
		expect(s.sides.red.ready).toBe(false);
		expect(s.sides.blu.ready).toBe(true);
		expect(refused(s, { seat: "red", type: "unready" }, T0)).toBe(
			"already_done"
		);
	});
});
