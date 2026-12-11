/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { Sim } from "./partner-script";
import { act } from "./partner-script";
import { sampleTrade } from "./sample-trade";
import {
	changedSinceReady,
	clearedNotice,
	eventLine,
	formatClock,
	HIGHLIGHT_MS,
	joinedText,
	parseCents,
	sideMarks,
	statusLine,
} from "./table-view";
import type { TradeState } from "./trade-machine";
import type { TradePlayer } from "./types";

const NOW = Date.UTC(2026, 10, 30, 12);

const built = (state: Parameters<typeof sampleTrade>[1]) => {
	const sample = sampleTrade(NOW, state);
	return { ...sample, trade: sample.sim.trade as TradeState };
};

describe("sideMarks", () => {
	test("marks what just arrived and what just left", () => {
		const { trade } = built("table");
		expect(sideMarks(trade, "blu", "red", NOW)).toEqual({
			creditsFresh: false,
			fresh: ["p-respawn"],
			gemsFresh: false,
			ghosts: ["p-bolt"],
		});
	});

	test("the marks fade after a few seconds", () => {
		const { trade } = built("table");
		const later = sideMarks(trade, "blu", "red", NOW + HIGHLIGHT_MS);
		expect(later.fresh).toEqual([]);
		expect(later.ghosts).toEqual([]);
	});

	test("changes since the viewer's Ready stay marked until they press it again", () => {
		const { trade } = built("cleared");
		const late = NOW + 10 * HIGHLIGHT_MS;
		expect(sideMarks(trade, "blu", "red", late)).toMatchObject({
			fresh: ["p-show-rare"],
			ghosts: ["p-show"],
		});
		// The other player sees their own side without those marks.
		expect(sideMarks(trade, "blu", "blu", late).fresh).toEqual([]);
	});
});

describe("Ready cleared", () => {
	test("is shown to the player whose Ready was taken, with what changed", () => {
		const { trade } = built("cleared");
		expect(clearedNotice(trade, "red")).toMatchObject({ seat: "blu" });
		expect(clearedNotice(trade, "blu")).toBeNull();
		expect(changedSinceReady(trade, "red")).toMatchObject({
			added: ["p-show-rare"],
			removed: ["p-show"],
		});
	});

	test("goes away when the player presses Ready again", () => {
		const { script, sim } = built("cleared");
		const version = sim.trade?.version ?? 0;
		const again: Sim = act(
			sim,
			{ seat: "red", type: "ready", version },
			script.ctx
		);
		const trade = again.trade as TradeState;
		expect(clearedNotice(trade, "red")).toBeNull();
		expect(changedSinceReady(trade, "red")).toBeNull();
	});

	test("nothing to show on a table where nobody was ready", () => {
		const { trade } = built("table");
		expect(clearedNotice(trade, "red")).toBeNull();
		expect(changedSinceReady(trade, "red")).toBeNull();
	});
});

describe("statusLine", () => {
	const line = (state: Parameters<typeof sampleTrade>[1]) =>
		statusLine(built(state).trade, "red", "Mika", NOW);

	test("says where the trade stands for the viewer", () => {
		expect(line("table")).toBe(
			"Any change by either of you clears Ready for both."
		);
		expect(line("ready")).toBe("You are ready. Waiting for Mika.");
		expect(line("review")).toContain("Confirm unlocks in a moment");
		expect(line("confirm")).toBe(
			"Mika confirmed. The trade happens when you confirm."
		);
		expect(line("left")).toContain("Mika left the table");
	});
});

describe("eventLine", () => {
	test("words every event from the viewer's side", () => {
		const { trade } = built("cleared");
		const lines = trade.events.map((event) =>
			eventLine(event, "red", "Mika", (id) => id)
		);
		expect(lines).toContain("You put down v-crown.");
		expect(lines).toContain("Mika took off p-show.");
		expect(lines).toContain("Mika changed credits from $0.00 to $2.50.");
		expect(lines).toContain("You are ready.");
		expect(lines.at(-2)).toBe("Ready was cleared for both.");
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
		expect(parseCents("12")).toBe(1200);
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
