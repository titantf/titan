/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { dealt, inReview, must, refused, T0 } from "./trade-fixtures";
import type { TradeAction } from "./trade-machine";
import {
	allowed,
	confirmOpensIn,
	GONE_GRACE_MS,
	graceLeft,
	IDLE_TIMEOUT_MS,
	REVIEW_COUNTDOWN_MS,
} from "./trade-machine";

describe("final review", () => {
	test("Confirm is locked during the countdown", () => {
		const s = inReview(T0);
		const confirm: TradeAction = {
			seat: "red",
			type: "confirm",
			version: s.version,
		};
		expect(confirmOpensIn(s, T0)).toBe(REVIEW_COUNTDOWN_MS);
		expect(allowed(s, "red", T0 + REVIEW_COUNTDOWN_MS - 1).confirm).toBe(false);
		expect(refused(s, confirm, T0 + REVIEW_COUNTDOWN_MS - 1)).toBe(
			"countdown_running"
		);
		expect(allowed(s, "red", T0 + REVIEW_COUNTDOWN_MS).confirm).toBe(true);
	});

	test("both confirm: the trade completes", () => {
		const at = T0 + REVIEW_COUNTDOWN_MS;
		let s = inReview(T0);
		s = must(s, { seat: "red", type: "confirm", version: s.version }, at);
		expect(s.phase).toBe("review");
		expect(
			refused(s, { seat: "red", type: "confirm", version: s.version }, at)
		).toBe("already_done");
		s = must(s, { seat: "blu", type: "confirm", version: s.version }, at);
		expect(s.phase).toBe("completed");
		expect(refused(s, { seat: "red", type: "cancel" }, at)).toBe("wrong_phase");
	});

	test("a change after one Confirm takes the Confirm away too", () => {
		const at = T0 + REVIEW_COUNTDOWN_MS;
		let s = inReview(T0);
		s = must(s, { seat: "red", type: "confirm", version: s.version }, at);
		const { version } = s;
		s = must(s, { itemId: "b1", seat: "blu", type: "remove_item" }, at);
		expect(s.sides.red.confirmed).toBe(false);
		expect(s.phase).toBe("open");
		// The old Confirm can't be replayed against the new table.
		expect(refused(s, { seat: "blu", type: "confirm", version }, at)).toBe(
			"wrong_phase"
		);
	});

	test("a new review starts a new countdown", () => {
		let s = inReview(T0);
		s = must(s, { seat: "red", type: "unready" }, T0 + 9000);
		s = must(
			s,
			{ seat: "red", type: "ready", version: s.version },
			T0 + 10_000
		);
		expect(confirmOpensIn(s, T0 + 10_000)).toBe(REVIEW_COUNTDOWN_MS);
	});

	test("an item that vanishes during review ends the trade", () => {
		const s = must(
			inReview(T0),
			{ itemId: "b1", type: "item_unavailable" },
			T0
		);
		expect(s.end).toMatchObject({
			by: "blu",
			itemId: "b1",
			reason: "item_unavailable",
		});
	});

	test("an item that vanishes on the open table is taken off", () => {
		const s = must(dealt(), { itemId: "b1", type: "item_unavailable" }, T0);
		expect(s.phase).toBe("open");
		expect(s.sides.blu.items).toEqual([]);
	});
});

describe("leaving, losing connection and idling", () => {
	test("a gone player gets a grace period, then the trade ends", () => {
		let s = inReview(T0);
		s = must(s, { seat: "blu", type: "disconnect" }, T0 + 1000);
		expect(s.phase).toBe("open");
		expect(s.sides.blu.ready).toBe(false);
		expect(s.sides.red.ready).toBe(true);
		expect(graceLeft(s, "blu", T0 + 1000)).toBe(GONE_GRACE_MS);
		expect(allowed(s, "blu", T0 + 1000).edit).toBe(false);
		const waiting = must(s, { type: "tick" }, T0 + GONE_GRACE_MS);
		expect(waiting.phase).toBe("open");
		const over = must(s, { type: "tick" }, T0 + 1000 + GONE_GRACE_MS);
		expect(over.end).toMatchObject({ by: "blu", reason: "gone" });
	});

	test("coming back in time keeps the table", () => {
		let s = must(dealt(), { seat: "blu", type: "disconnect" }, T0);
		s = must(s, { seat: "blu", type: "reconnect" }, T0 + 5000);
		expect(s.sides.blu.presence).toBe("here");
		expect(must(s, { type: "tick" }, T0 + GONE_GRACE_MS + 1).phase).toBe(
			"open"
		);
		expect(s.sides.blu.items).toEqual(["b1"]);
	});

	test("a table nobody touches times out; a message resets the clock", () => {
		const s = dealt();
		const idle = must(s, { type: "tick" }, T0 + IDLE_TIMEOUT_MS);
		expect(idle.end?.reason).toBe("timed_out");
		const talked = must(s, { seat: "red", type: "activity" }, T0 + 60_000);
		expect(must(talked, { type: "tick" }, T0 + IDLE_TIMEOUT_MS).phase).toBe(
			"open"
		);
	});

	test("either player can cancel a live trade; nothing works after the end", () => {
		const s = must(inReview(T0), { seat: "blu", type: "cancel" }, T0);
		expect(s.end).toMatchObject({ by: "blu", reason: "cancelled" });
		const add: TradeAction = { itemId: "r2", seat: "red", type: "add_item" };
		expect(refused(s, add, T0)).toBe("wrong_phase");
		expect(refused(s, { seat: "red", type: "cancel" }, T0)).toBe("wrong_phase");
	});
});
