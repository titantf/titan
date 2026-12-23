import { describe, expect, test } from "bun:test";

import {
	againText,
	craftHint,
	FREE_TEXT,
	issueChip,
	slotLabel,
} from "./labels";
import { slotsOf } from "./rules";
import { ITEMS } from "./sample-blueprints";
import { bp, own } from "./test-kit";

const base = { empty: 0, limit: null, lost: 0, ok: false, slots: 6 };

describe("the line next to Craft", () => {
	test("ready says how many items it destroys", () => {
		expect(craftHint({ ...base, ok: true })).toBe(
			"Ready. This destroys 6 items."
		);
	});

	test("a used-up daily limit wins over ready", () => {
		expect(craftHint({ ...base, limit: 0, ok: true })).toBe(
			"Daily limit reached"
		);
		expect(craftHint({ ...base, limit: 2, ok: true })).toBe(
			"Ready. This destroys 6 items."
		);
	});

	test("gone items come before empty slots", () => {
		expect(craftHint({ ...base, empty: 2, lost: 1 })).toBe(
			"Replace 1 item that is gone"
		);
		expect(craftHint({ ...base, lost: 2 })).toBe(
			"Replace 2 items that are gone"
		);
	});

	test("empty slots, or items that cannot be used", () => {
		expect(craftHint({ ...base, empty: 1 })).toBe("1 slot to fill");
		expect(craftHint({ ...base, empty: 4 })).toBe("4 slots to fill");
		expect(craftHint(base)).toBe("Some items cannot be used any more");
	});

	test("after a craft that cannot be repeated", () => {
		expect(againText(0)).toBe("Daily limit reached. It resets at 00:00 UTC.");
		expect(againText(null)).toBe(
			"You do not have the items to craft this again"
		);
	});
});

describe("the words that free an item", () => {
	test("only what can't be undone asks first", () => {
		expect(FREE_TEXT.equipped.ask).toBeUndefined();
		expect(FREE_TEXT.favourite.ask).toBeUndefined();
		expect(FREE_TEXT.listed.ask?.title("Rare Blade Trail")).toBe(
			"Remove your listing of Rare Blade Trail?"
		);
		expect(FREE_TEXT.trade.ask?.title("Rare Blade Trail")).toBe(
			"Cancel the trade offer that includes Rare Blade Trail?"
		);
	});
});

describe("slot words", () => {
	test("the chip under a slot", () => {
		expect(issueChip(undefined)).toBeUndefined();
		expect(issueChip({ code: "empty" })).toBeUndefined();
		expect(issueChip({ code: "gone" }, "sold")).toBe("Sold");
		expect(issueChip({ code: "gone" })).toBe("Gone");
		expect(issueChip({ code: "locked", lock: "equipped" })).toBe("Worn");
		expect(issueChip({ code: "mismatch" })).toBe("Does not fit this slot");
	});

	test("what a screen reader hears", () => {
		const [slot] = slotsOf(bp("combine-rare"));
		if (!slot) {
			throw new Error("no slot");
		}
		const blade = own(ITEMS.blade);
		expect(slotLabel(slot, undefined, undefined, false)).toBe(
			"Slot 1, empty. Takes 1 Rare item"
		);
		expect(slotLabel(slot, blade, undefined, false)).toBe(
			"Slot 1: Rare Blade Trail. Take it out"
		);
		expect(slotLabel(slot, blade, "Sold", false)).toBe(
			"Slot 1: Rare Blade Trail. Sold. Take it out"
		);
		expect(slotLabel(slot, blade, undefined, true)).toBe(
			"Slot 1: Rare Blade Trail, destroyed"
		);
	});
});
