import { describe, expect, test } from "bun:test";

import {
	applyAction,
	availableActions,
	countItems,
	itemSeverity,
	nextAfter,
	reasonCounts,
	undoOf,
	visibleItems,
} from "./moderation-logic";
import { SAMPLE_ACTOR, sampleItems } from "./sample-data";
import type { ModFilters } from "./types";

const NOW = Date.UTC(2026, 11, 1, 12);
const items = sampleItems(NOW);
const queue: ModFilters = { kind: "any", q: "", reason: "any", view: "queue" };
const byId = (id: string, list = items) => {
	const found = list.find((i) => i.id === id);
	if (!found) {
		throw new Error(`no ${id}`);
	}
	return found;
};

describe("queue", () => {
	test("holds only visible, reported, not-yet-kept items", () => {
		const ids = visibleItems(items, queue, NOW).map((i) => i.id);
		expect(ids).not.toContain("p-5524"); // no reports
		expect(ids).not.toContain("fr-4390"); // removed
		expect(ids).toContain("t-901");
	});

	test("puts the phishing thread with four reports first and off-topic last", () => {
		const ids = visibleItems(items, queue, NOW).map((i) => i.id);
		expect(ids[0]).toBe("t-901");
		expect(ids.at(-1)).toBe("t-877");
	});

	test("filters by kind, reason and text", () => {
		expect(
			visibleItems(items, { ...queue, kind: "comment" }, NOW).map((i) => i.id)
		).toEqual(["c-7781"]);
		expect(
			visibleItems(items, { ...queue, reason: "cheating" }, NOW).map(
				(i) => i.id
			)
		).toEqual(["fr-4412"]);
		expect(
			visibleItems(items, { ...queue, q: "GIFT CARD" }, NOW).map((i) => i.id)
		).toEqual(["p-5530"]);
	});

	test("counts waiting and removed items", () => {
		const c = countItems(items);
		expect(c.waiting).toBe(6);
		expect(c.removed).toBe(1);
		expect(c.oldestWaiting).not.toBeNull();
	});
});

describe("reasons", () => {
	test("most reported reason comes first", () => {
		expect(reasonCounts(byId("t-901"))).toEqual([
			{ count: 3, reason: "scam" },
			{ count: 1, reason: "spam" },
		]);
	});

	test("severity is the worst reason", () => {
		expect(itemSeverity(byId("t-901"))).toBe("high");
		expect(itemSeverity(byId("fr-4412"))).toBe("medium");
		expect(itemSeverity(byId("p-5524"))).toBeNull();
	});
});

describe("actions", () => {
	test("remove hides the item, logs it, bumps the author's record, and undo restores it", () => {
		const action = {
			note: "",
			notify: true,
			reason: "scam",
			type: "remove",
		} as const;
		const removed = applyAction(items, ["t-901"], action, SAMPLE_ACTOR, NOW);
		const t = byId("t-901", removed.items);
		expect(t.status).toBe("removed");
		expect(t.removal?.reason).toBe("scam");
		expect(t.author.record.removals).toBe(1);
		expect(removed.log).toHaveLength(1);
		expect(
			visibleItems(removed.items, queue, NOW).map((i) => i.id)
		).not.toContain("t-901");

		const undo = undoOf(action);
		expect(undo).toEqual({ type: "restore" });
		const back = applyAction(
			removed.items,
			["t-901"],
			undo ?? { type: "restore" },
			SAMPLE_ACTOR,
			NOW
		);
		expect(byId("t-901", back.items).status).toBe("visible");
		expect(byId("t-901", back.items).author.record.removals).toBe(0);
	});

	test("keep closes the reports but leaves the item up", () => {
		const r = applyAction(
			items,
			["t-877"],
			{ type: "dismiss" },
			SAMPLE_ACTOR,
			NOW
		);
		expect(byId("t-877", r.items).status).toBe("visible");
		expect(byId("t-877", r.items).reportsDismissed).toBe(true);
	});

	test("mute and ban apply to every item by that author, logged once per author", () => {
		const r = applyAction(
			items,
			["t-901", "p-5530"],
			{ days: 7, reason: "Phishing", type: "ban" },
			SAMPLE_ACTOR,
			NOW
		);
		expect(r.log).toHaveLength(1);
		expect(byId("t-901", r.items).author.record.banned).toBe(true);
		expect(byId("p-5530", r.items).author.record.banned).toBe(true);
		expect(availableActions(byId("t-901", r.items)).has("ban")).toBe(false);
	});

	test("lock and pin only apply to threads", () => {
		expect(availableActions(byId("t-901")).has("lock")).toBe(true);
		expect(availableActions(byId("c-7781")).has("lock")).toBe(false);
		const r = applyAction(
			items,
			["c-7781"],
			{ locked: true, type: "lock" },
			SAMPLE_ACTOR,
			NOW
		);
		expect(r.log).toHaveLength(0);
	});

	test("removed items can be restored but not removed again", () => {
		const a = availableActions(byId("fr-4390"));
		expect(a.has("restore")).toBe(true);
		expect(a.has("remove")).toBe(false);
	});
});

describe("nextAfter", () => {
	const list = visibleItems(items, queue, NOW);
	test("moves to the next item when the current one leaves", () => {
		expect(nextAfter(list, [list[0].id], list[0].id)).toBe(list[1].id);
	});
	test("steps back at the end of the list", () => {
		const last = list.at(-1)?.id ?? null;
		expect(nextAfter(list, [last ?? ""], last)).toBe(list.at(-2)?.id ?? null);
	});
	test("stays put when the current item is still there", () => {
		expect(nextAfter(list, [list[2].id], list[0].id)).toBe(list[0].id);
	});
});
