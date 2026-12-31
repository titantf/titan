import { describe, expect, test } from "bun:test";

import { boardEnd, openRunsText, takeText } from "./format";

describe("what a player who may take a Workshop contract is told", () => {
	test("how to take it while a slot is free", () => {
		const { text, title } = takeText({ runLimitHours: 24, slotsLeft: 1 });
		expect(title).toBe("You can take this contract");
		expect(text).toContain("Finish within 1 day");
	});

	test("that it is full when other players hold every slot", () => {
		const { text, title } = takeText({ runLimitHours: 24, slotsLeft: 0 });
		expect(title).toBe("No slot is free right now");
		expect(text).not.toContain("ConTracker");
	});
});

const endsAt = "2027-01-07T12:00:00.000Z";
const OVER = ["cancelled", "ended", "rejected", "taken_down"] as const;

describe("when a Workshop contract leaves the board", () => {
	test("a live one says its end", () => {
		expect(boardEnd({ endsAt, status: "live" })).toBe(endsAt);
	});

	test("one that waits for review or is over says none", () => {
		for (const status of ["pending", ...OVER] as const) {
			expect(boardEnd({ endsAt, status })).toBeNull();
		}
	});
});

describe("what the author is told about open runs", () => {
	test("a live contract cannot be cancelled", () => {
		expect(openRunsText({ activeRuns: 1, status: "live" })).toBe(
			"1 player is working on it now, so it cannot be cancelled."
		);
		expect(openRunsText({ activeRuns: 2, status: "live" })).toContain(
			"2 players are working"
		);
	});

	test("an ended one says when the rest comes back", () => {
		for (const activeRuns of [1, 2]) {
			const text = openRunsText({ activeRuns, status: "ended" });
			expect(text).toContain("goes back to the author");
			expect(text).not.toContain("cancelled");
		}
	});

	test("nothing without open runs", () => {
		expect(openRunsText({ activeRuns: 0, status: "live" })).toBeNull();
	});
});
