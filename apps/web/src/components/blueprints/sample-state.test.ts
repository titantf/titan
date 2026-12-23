import { describe, expect, test } from "bun:test";

import { ITEMS } from "./sample-blueprints";
import { sampleCraft, sampleFree, sampleState } from "./sample-state";
import { bp, copies, NOW, own } from "./test-kit";
import type { CraftingState } from "./types";

const AT = new Date(NOW).toISOString();

function ready(): CraftingState {
	const state = sampleState(NOW, "ready");
	if (!state) {
		throw new Error("the ready sample has a player");
	}
	return state;
}

describe("the sample player frees an item", () => {
	test("only that item changes", () => {
		const start = ready();
		const worn = start.inventory.find((item) => item.equipped);
		const id = worn?.id ?? "";
		const { inventory } = sampleFree(start, id, "equipped");
		expect(inventory.find((item) => item.id === id)?.equipped).toBe(false);
		expect(inventory.filter((item) => item.id !== id)).toEqual(
			start.inventory.filter((item) => item.id !== id)
		);
	});
});

describe("the sample craft", () => {
	test("the inputs leave, the result arrives signed", () => {
		const start = ready();
		const dust = start.inventory.filter((i) => i.itemId === "dust").slice(0, 3);
		const done = sampleCraft(bp("refine-dust"), dust, start, 1, AT);
		const gone = new Set(dust.map((item) => item.id));
		expect(done.record.result.itemId).toBe("refined");
		expect(done.state.inventory.some((item) => gone.has(item.id))).toBe(false);
		expect(done.state.inventory).toHaveLength(start.inventory.length - 2);
		expect(done.state.inventory[0]?.craftedBy).toBe("Mika");
		expect(done.state.history[0]).toBe(done.record);
		expect(done.state.craftedToday).toEqual(start.craftedToday);
	});

	test("a limited blueprint counts the craft", () => {
		const start = ready();
		const items = [...copies(ITEMS.dna, 5), ...copies(ITEMS.refined, 3)];
		const done = sampleCraft(bp("legendary-forge"), items, start, 2, AT);
		expect(done.state.craftedToday["legendary-forge"]).toBe(2);
		expect(done.record.result.quality).toBe("Legendary");
	});

	test("one untradable input makes the result untradable", () => {
		const start = ready();
		const items = [own(ITEMS.dust), own(ITEMS.dust, { tradable: false })];
		const done = sampleCraft(bp("grind-common"), items, start, 3, AT);
		expect(done.record.tradable).toBe(false);
		expect(done.state.inventory[0]?.tradable).toBe(false);
	});

	test("the same seed rolls the same item", () => {
		const start = ready();
		const items = copies(ITEMS.donuts, 4);
		const a = sampleCraft(bp("combine-uncommon"), items, start, 7, AT);
		const b = sampleCraft(bp("combine-uncommon"), items, start, 7, AT);
		expect(a.record.result.itemId).toBe(b.record.result.itemId);
	});

	test("the limit sample has both daily limits used up", () => {
		const state = sampleState(NOW, "limit");
		expect(state?.craftedToday).toEqual({
			"legendary-forge": 3,
			"reroll-epic": 5,
		});
	});
});
