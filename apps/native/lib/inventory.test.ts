/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { GIFT_WRAP_FUNCTION } from "@hype/contracts/gift-wrap";

import {
	canList,
	inventoryCountsLabel,
	isStuckItem,
	itemElsewhere,
	listRefusal,
} from "./inventory";

const wrap = { at: "2026-12-24T00:00:00.000Z", by: null, self: true };
const broken = { left: 0, max: 400, name: "Broken", percent: 0 };

describe("canList", () => {
	test("favourited items are not listable (server rejects FAVOURITE)", () => {
		expect(canList({ favourite: true })).toBe(false);
		expect(canList({ favourite: false })).toBe(true);
	});

	test("an item that cannot be sold is not listable and says why (#530)", () => {
		const market = "This item cannot be sold on the Marketplace.";
		expect(listRefusal({ favourite: false, refusals: { market } })).toBe(
			market
		);
		// Another way out being closed does not stop a listing.
		expect(
			canList({
				favourite: false,
				refusals: { gift: "This item cannot be given." },
			})
		).toBe(true);
	});

	test("a wrapped present is refused in the list, not after the price", () => {
		expect(listRefusal({ favourite: false, item: { wrap } })).toContain(
			"unwrap it"
		);
		expect(canList({ favourite: false, item: { wrap: null } })).toBe(true);
	});
});

describe("itemElsewhere", () => {
	const NOW = Date.parse("2026-12-27T12:00:00.000Z");
	const item = { function: "", type: "Hat" };

	test("chests and fragments are opened on the website, not in game", () => {
		for (const primary of ["open", "open-fragment"] as const) {
			expect(itemElsewhere(item, primary, NOW)?.button).toBe(
				"Open on titan.tf"
			);
		}
	});

	test("a sealed Time Capsule says when it opens and has no button", () => {
		const sealed = { ...item, opensAt: "2026-12-29T15:00:00.000Z" };
		expect(itemElsewhere(sealed, "open", NOW)).toEqual({
			note: "Sealed. It opens in 2d 3h.",
		});
		const due = { ...item, opensAt: "2026-12-27T12:00:00.000Z" };
		expect(itemElsewhere(due, "open", NOW)?.button).toBe("Open on titan.tf");
	});

	test("eggs, pet food, tools and Gift Wrap have a way to use them", () => {
		expect(itemElsewhere({ ...item, type: "Pet Egg" }, null, NOW)?.button).toBe(
			"Hatch on titan.tf"
		);
		for (const used of [
			{ ...item, type: "Pet Food" },
			{ ...item, type: "Naming Tag" },
			{ ...item, type: "Paint Can" },
			{ function: GIFT_WRAP_FUNCTION, type: "Consumable" },
		]) {
			expect(itemElsewhere(used, null, NOW)?.button).toBe("Use on titan.tf");
		}
	});

	test("a present is unwrapped first, whatever is inside", () => {
		expect(isStuckItem({ wrap })).toBe(true);
		expect(itemElsewhere({ ...item, wrap }, "use", NOW)?.button).toBe(
			"Unwrap or send on titan.tf"
		);
	});

	test("a broken weapon says so and leads nowhere", () => {
		expect(isStuckItem({ wear: broken })).toBe(true);
		const words = itemElsewhere({ ...item, wear: broken }, null, NOW);
		expect(words?.note).toContain("broke");
		expect(words?.button).toBeUndefined();
	});

	test("in-game items keep their line, other items say nothing", () => {
		expect(isStuckItem({ wear: null, wrap: null })).toBe(false);
		expect(itemElsewhere(item, "in-game", NOW)).toEqual({
			note: "This item is used in-game.",
		});
		expect(itemElsewhere(item, "use", NOW)).toBeNull();
		expect(itemElsewhere(item, null, NOW)).toBeNull();
	});
});

describe("inventoryCountsLabel", () => {
	test("items and copies in games, no slot count", () => {
		const label = inventoryCountsLabel({ held: 2, total: 6 });
		expect(label).toBe("6 items · 2 in games");
		expect(label).not.toContain("slot");
		expect(inventoryCountsLabel({ held: 0, total: 1 })).toBe(
			"1 item · 0 in games"
		);
		expect(
			inventoryCountsLabel({ held: 0, total: 1200 }, (n) =>
				n.toLocaleString("en-US")
			)
		).toBe("1,200 items · 0 in games");
	});
});
