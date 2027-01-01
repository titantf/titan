/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	applyTrade,
	createTrade,
	REVIEW_COUNTDOWN_MS,
	type TradeAction,
	type TradeContext,
	type TradeState,
} from "@hype/contracts/live-trade-machine";

import {
	changedSinceReady,
	clearedByServer,
	clearedNotice,
	eventLine,
	formatClock,
	HIGHLIGHT_MS,
	joinedText,
	parseCents,
	sideMarks,
	statusLine,
} from "./table-view";
import type { TradePlayer } from "./types";

const NOW = Date.UTC(2026, 10, 30, 12);

/** Long enough ago that no mark of it is left. */
const BEFORE = NOW - 60_000;

const item = (owner: "blu" | "red") => ({ owner, tradable: true });
const CTX: TradeContext = {
	balances: {
		blu: { credits: 900, gems: 15 },
		red: { credits: 4200, gems: 120 },
	},
	items: {
		"m-bolt": item("blu"),
		"m-show": item("blu"),
		"m-show-rare": item("blu"),
		"v-crown": item("red"),
	},
};

function play(trade: TradeState, action: TradeAction, at = NOW): TradeState {
	const result = applyTrade(trade, action, at, CTX);
	if (!result.ok) {
		throw new Error(`${action.type} refused: ${result.error}`);
	}
	return result.state;
}

const ready = (trade: TradeState, seat: "blu" | "red", at = NOW) =>
	play(trade, { seat, type: "ready", version: trade.version }, at);

/** RED has a crown down, BLU a show item and $2.50. All of it a while ago. */
function table(): TradeState {
	let t = createTrade(BEFORE);
	t = play(t, { seat: "blu", type: "accept" }, BEFORE);
	t = play(t, { itemId: "v-crown", seat: "red", type: "add_item" }, BEFORE);
	t = play(t, { itemId: "m-show", seat: "blu", type: "add_item" }, BEFORE);
	return play(t, { amount: 250, seat: "blu", type: "set_credits" }, BEFORE);
}

/** RED was ready; BLU then swapped the show item for a look-alike. */
function cleared(): TradeState {
	let t = ready(table(), "red", BEFORE);
	t = play(t, { itemId: "m-show", seat: "blu", type: "remove_item" });
	return play(t, { itemId: "m-show-rare", seat: "blu", type: "add_item" });
}

describe("sideMarks", () => {
	test("marks what just arrived and what just left, and they fade", () => {
		let t = play(table(), {
			itemId: "m-show",
			seat: "blu",
			type: "remove_item",
		});
		t = play(t, { itemId: "m-bolt", seat: "blu", type: "add_item" });
		expect(sideMarks(t, "blu", "red", NOW)).toEqual({
			creditsFresh: false,
			fresh: ["m-bolt"],
			gemsFresh: false,
			ghosts: ["m-show"],
		});
		const later = sideMarks(t, "blu", "red", NOW + HIGHLIGHT_MS);
		expect(later.fresh).toEqual([]);
		expect(later.ghosts).toEqual([]);
	});

	test("changes since the viewer's Ready stay marked until they press it again", () => {
		const late = NOW + 10 * HIGHLIGHT_MS;
		expect(sideMarks(cleared(), "blu", "red", late)).toMatchObject({
			fresh: ["m-show-rare"],
			ghosts: ["m-show"],
		});
		// The other player sees their own side without those marks.
		expect(sideMarks(cleared(), "blu", "blu", late).fresh).toEqual([]);
	});
});

describe("Ready cleared", () => {
	test("is shown to the player whose Ready was taken, with what changed", () => {
		const t = cleared();
		expect(clearedNotice(t, "red")).toMatchObject({ seat: "blu" });
		expect(clearedNotice(t, "blu")).toBeNull();
		expect(changedSinceReady(t, "red")).toMatchObject({
			added: ["m-show-rare"],
			removed: ["m-show"],
		});
	});

	test("goes away when the player presses Ready again", () => {
		const t = ready(cleared(), "red");
		expect(clearedNotice(t, "red")).toBeNull();
		expect(changedSinceReady(t, "red")).toBeNull();
	});

	test("says why the server cleared it, from the viewer's side (#5443)", () => {
		const why = (action: TradeAction, viewer: "blu" | "red") => {
			const t = play(ready(table(), viewer), action);
			const notice = clearedNotice(t, viewer);
			expect(notice).toMatchObject({ seat: null });
			return clearedByServer(t, notice?.id ?? 0, viewer, "Mika", (id) => id);
		};
		const broke: TradeAction = {
			credits: 249,
			gems: 0,
			seat: "blu",
			type: "balance",
		};
		expect(why(broke, "red")).toBe(
			"Mika's credits were taken off, because the balance is too low now."
		);
		expect(why(broke, "blu")).toStartWith("Your credits were taken off");
		expect(why({ itemId: "m-show", type: "item_unavailable" }, "red")).toBe(
			"m-show left Mika's inventory and was taken off."
		);
		expect(why({ itemId: "m-show", type: "item_changed" }, "red")).toBe(
			"Mika changed m-show. Look at it again."
		);
		expect(why({ type: "terms_changed" }, "red")).toContain("the trade tax");
	});

	test("nothing to show on a table where nobody was ready", () => {
		expect(clearedNotice(table(), "red")).toBeNull();
		expect(changedSinceReady(table(), "red")).toBeNull();
	});
});

describe("statusLine", () => {
	const line = (trade: TradeState, now = NOW) =>
		statusLine(trade, "red", "Mika", now);

	test("says where the trade stands for the viewer", () => {
		expect(line(table())).toBe(
			"Any change by either of you clears Ready for both."
		);
		const one = ready(table(), "red");
		expect(line(one)).toBe("You are ready. Waiting for Mika.");
		const review = ready(one, "blu");
		expect(line(review)).toContain("Confirm unlocks in a moment");
		const open = NOW + REVIEW_COUNTDOWN_MS;
		const confirmed = play(
			review,
			{ seat: "blu", type: "confirm", version: review.version },
			open
		);
		expect(line(confirmed, open)).toBe(
			"Mika confirmed. The trade happens when you confirm."
		);
		const left = play(table(), { seat: "blu", type: "disconnect" });
		expect(line(left)).toContain("Mika left the table");
	});
});

describe("eventLine", () => {
	test("words every event from the viewer's side", () => {
		const { events } = cleared();
		const lines = events.map((event) =>
			eventLine(event, "red", "Mika", (id) => id)
		);
		expect(lines).toContain("You put down v-crown.");
		expect(lines).toContain("Mika took off m-show.");
		expect(lines).toContain(
			"Mika changed credits from $0.00 credits to $2.50 credits."
		);
		expect(lines).toContain("You are ready.");
		expect(lines).toContain("Ready was cleared for both.");
		expect(lines.every((text) => text !== null)).toBe(true);
	});
});

describe("small formatters", () => {
	test("formatClock rounds up to whole seconds", () => {
		expect(formatClock(60_000)).toBe("1:00");
		expect(formatClock(41_200)).toBe("0:42");
		expect(formatClock(-5)).toBe("0:00");
	});

	test("parseCents reads what players type", () => {
		expect(parseCents("")).toBe(0);
		expect(parseCents("2.5")).toBe(250);
		expect(parseCents("$2.50")).toBe(250);
		expect(parseCents("2,05")).toBe(205);
		expect(parseCents(".5")).toBe(50);
		expect(parseCents("$.5")).toBe(50);
		expect(parseCents("12")).toBe(1200);
		expect(parseCents("1,000")).toBe(100_000);
		expect(parseCents("1,000.25")).toBe(100_025);
		expect(parseCents("-1")).toBeNull();
		expect(parseCents("1.234")).toBeNull();
		expect(parseCents("abc")).toBeNull();
		expect(parseCents(".")).toBeNull();
	});

	test("joinedText only speaks about new accounts", () => {
		const player = (days: number, tradesCompleted: number) =>
			({
				joinedAt: new Date(NOW - days * 86_400_000).toISOString(),
				tradesCompleted,
			}) as TradePlayer;
		expect(joinedText(player(2, 0), NOW)).toBe(
			"Joined 2 days ago, no finished trades yet."
		);
		expect(joinedText(player(1, 3), NOW)).toBe(
			"Joined 1 day ago, 3 finished trades."
		);
		expect(joinedText(player(0.3, 1), NOW)).toBe(
			"Joined today, 1 finished trade."
		);
		expect(joinedText(player(400, 50), NOW)).toBeNull();
	});
});
