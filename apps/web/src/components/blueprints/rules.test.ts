import { describe, expect, test } from "bun:test";

import { autoFill } from "./fill";
import {
	freeableLock,
	freed,
	lockOf,
	matches,
	slotFor,
	slotsOf,
	validatePicks,
} from "./rules";
import { ITEMS } from "./sample-blueprints";
import { bp, copies, own, pickAt, row } from "./test-kit";
import type { OwnedItem } from "./types";

describe("locks", () => {
	test("worn, favourite, listed, in a trade and uncraftable items are locked", () => {
		expect(lockOf(own(ITEMS.cookies))).toBeNull();
		expect(lockOf(own(ITEMS.cookies, { equipped: true }))).toBe("equipped");
		expect(lockOf(own(ITEMS.cookies, { favourite: true }))).toBe("favourite");
		expect(lockOf(own(ITEMS.cookies, { listed: true }))).toBe("listed");
		expect(lockOf(own(ITEMS.cookies, { inTrade: true }))).toBe("trade");
		expect(lockOf(own(ITEMS.cookies, { uncraftable: true }))).toBe(
			"uncraftable"
		);
	});

	test("the reason that cannot be undone wins", () => {
		const item = own(ITEMS.cookies, { favourite: true, uncraftable: true });
		expect(lockOf(item)).toBe("uncraftable");
	});

	test("an untradable item is not locked", () => {
		expect(lockOf(own(ITEMS.cookies, { tradable: false }))).toBeNull();
	});
});

describe("freeing an item", () => {
	const rares = bp("combine-rare");

	test("one lock comes off at a time, the next one shows", () => {
		const item = own(ITEMS.blade, { equipped: true, favourite: true });
		expect(freeableLock(item)).toBe("equipped");
		const once = freed(item, "equipped");
		expect(freeableLock(once)).toBe("favourite");
		expect(freeableLock(freed(once, "favourite"))).toBeNull();
		const traded = own(ITEMS.blade, { inTrade: true });
		expect(freed(traded, "trade").inTrade).toBe(false);
	});

	test("an uncraftable item cannot be freed", () => {
		const item = own(ITEMS.blade, { favourite: true, uncraftable: true });
		expect(freeableLock(item)).toBeNull();
	});

	test("a freed item goes into the slot being filled, or one it fits", () => {
		const item = own(ITEMS.blade);
		expect(slotFor(rares, item, {}, [item], "in:2")?.key).toBe("in:2");
		expect(slotFor(rares, item, {}, [item], "refined:0")?.key).toBe("in:0");
		expect(slotFor(rares, own(ITEMS.cookies), {}, [])).toBeUndefined();
	});

	test("an item that is still locked, or in a slot already, stays out", () => {
		const locked = own(ITEMS.blade, { listed: true });
		expect(slotFor(rares, locked, {}, [locked])).toBeUndefined();
		const item = own(ITEMS.blade);
		const picks = { "in:1": item };
		expect(slotFor(rares, item, picks, [item])).toBeUndefined();
	});

	test("a 'same item' row that is started takes no other item", () => {
		const dupes = bp("combine-duplicates");
		const [first, second] = copies(ITEMS.cookies, 2) as [OwnedItem, OwnedItem];
		const candy = own(ITEMS.candies);
		const inventory = [first, second, candy];
		const picks = { "in:1": first };
		expect(slotFor(dupes, candy, picks, inventory)).toBeUndefined();
		expect(slotFor(dupes, second, picks, inventory)?.key).toBe("in:0");
	});
});

describe("matching", () => {
	const anyCommon = row("grind-common");
	const rareTrail = row("reroll-rare-trail");

	test("quality and type must both fit", () => {
		expect(matches(anyCommon, ITEMS.cookies)).toBe(true);
		expect(matches(anyCommon, ITEMS.donuts)).toBe(false);
		expect(matches(rareTrail, ITEMS.blade)).toBe(true);
		expect(matches(rareTrail, ITEMS.spaceWarp)).toBe(false);
	});

	test("an 'any item' slot never takes materials, chests or cards", () => {
		expect(matches(anyCommon, ITEMS.dust)).toBe(false);
		expect(matches(anyCommon, ITEMS.fragment)).toBe(false);
		expect(matches(row("combine-rare"), ITEMS.chest)).toBe(false);
	});

	test("a slot that names the item takes it", () => {
		expect(matches(row("refine-dust"), ITEMS.dust)).toBe(true);
		expect(matches(row("refine-dust"), ITEMS.refined)).toBe(false);
	});
});

describe("input validation", () => {
	const blueprint = bp("combine-rare");
	const rares = copies(ITEMS.blueLightning, 5);
	const refined = own(ITEMS.refined);
	const inventory = [...rares, refined];
	const full = autoFill(blueprint, inventory).picks;

	test("a full, valid set of picks is ok", () => {
		expect(slotsOf(blueprint)).toHaveLength(6);
		expect(validatePicks(blueprint, full, inventory)).toEqual({
			issues: {},
			ok: true,
		});
	});

	test("an empty slot is not ok", () => {
		const { "in:4": _, ...rest } = full;
		expect(validatePicks(blueprint, rest, inventory).issues).toEqual({
			"in:4": { code: "empty" },
		});
	});

	test("an item sold or traded away meanwhile is caught", () => {
		const sold = pickAt(full, "in:1");
		const left = inventory.filter((item) => item.id !== sold?.id);
		const check = validatePicks(blueprint, full, left);
		expect(check.ok).toBe(false);
		expect(check.issues).toEqual({ "in:1": { code: "gone" } });
	});

	test("an item listed or favourited meanwhile is caught", () => {
		const changed = inventory.map((item) =>
			item.id === pickAt(full, "in:0")?.id ? { ...item, listed: true } : item
		);
		expect(validatePicks(blueprint, full, changed).issues).toEqual({
			"in:0": { code: "locked", lock: "listed" },
		});
	});

	test("one item cannot fill two slots, and must fit its slot", () => {
		const first = full["in:0"] as OwnedItem;
		const twice = { ...full, "in:1": first, [`${refined.itemId}:0`]: first };
		expect(validatePicks(blueprint, twice, inventory).issues).toEqual({
			"in:1": { code: "repeat" },
			"refined:0": { code: "mismatch" },
		});
	});

	test("a 'same item' row refuses a different item", () => {
		const dupes = bp("combine-duplicates");
		const cookies = copies(ITEMS.cookies, 2);
		const candy = own(ITEMS.candies);
		const picks = { "in:0": cookies[0], "in:1": cookies[1], "in:2": candy };
		expect(
			validatePicks(dupes, picks as Record<string, OwnedItem>, [
				...cookies,
				candy,
			]).issues
		).toEqual({ "in:2": { code: "not-same" } });
	});
});
