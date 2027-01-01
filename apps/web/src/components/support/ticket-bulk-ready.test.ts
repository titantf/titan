import { expect, test } from "bun:test";

import { bulkReady, NOBODY } from "./ticket-bulk-ready";

test("assigning waits for a choice, and nobody is one", () => {
	expect(bulkReady("assign", { assignee: "", tag: null })).toBe(false);
	expect(bulkReady("assign", { assignee: NOBODY, tag: null })).toBe(true);
	expect(bulkReady("assign", { assignee: "a".repeat(24), tag: null })).toBe(
		true
	);
});

test("a tag needs letters or numbers, the rest needs nothing", () => {
	expect(bulkReady("tag", { assignee: "", tag: null })).toBe(false);
	expect(bulkReady("tag", { assignee: "", tag: "refund" })).toBe(true);
	expect(bulkReady("close", { assignee: "", tag: null })).toBe(true);
});
