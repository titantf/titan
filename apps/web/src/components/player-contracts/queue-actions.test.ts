import { describe, expect, test } from "bun:test";

import { actionsOf, needsOtherStaff } from "./queue-actions";

const AUTHOR = "76561190000000001";
const STAFF = "76561190000000002";

const item = (
	status: "ended" | "live" | "pending",
	{ escrowCents = 0, itemsHeld = 0 } = {}
) => ({
	author: { steamId: AUTHOR },
	ledger: { escrowCents, itemsHeld },
	status,
});

describe("what staff can do with a player bounty", () => {
	test("approve or reject one that waits", () => {
		expect(actionsOf(item("pending"), STAFF)).toEqual(["approve", "reject"]);
		expect(actionsOf(item("pending"), null)).toEqual(["approve", "reject"]);
		expect(needsOtherStaff(item("pending"), STAFF)).toBe(false);
	});

	test("not approve their own, which the server refuses", () => {
		expect(actionsOf(item("pending"), AUTHOR)).toEqual(["reject"]);
		expect(needsOtherStaff(item("pending"), AUTHOR)).toBe(true);
	});

	test("take down a live one, also their own", () => {
		expect(actionsOf(item("live"), STAFF)).toEqual(["takedown"]);
		expect(actionsOf(item("live"), AUTHOR)).toEqual(["takedown"]);
		expect(needsOtherStaff(item("live"), AUTHOR)).toBe(false);
	});

	test("take down an ended one only while it holds something", () => {
		expect(actionsOf(item("ended"), STAFF)).toEqual([]);
		expect(actionsOf(item("ended", { escrowCents: 5 }), STAFF)).toEqual([
			"takedown",
		]);
		expect(actionsOf(item("ended", { itemsHeld: 1 }), STAFF)).toEqual([
			"takedown",
		]);
	});
});
