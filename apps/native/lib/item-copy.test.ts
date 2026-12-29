/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { CasinoItem } from "@hype/contracts/casino";

import { copyMarks, copyName } from "./item-copy";

describe("one copy of an item", () => {
	test("a plain copy has its own name and nothing to add", () => {
		expect(copyName({ name: "Party Hat" })).toBe("Party Hat");
		expect(copyMarks({ name: "Party Hat" })).toEqual([]);
	});

	test("Shiny and Unusual are part of the name, the effect is a mark", () => {
		const item = {
			name: "Party Hat",
			shiny: true,
			unusual: { id: 13, name: "Burning Flames" },
		};
		expect(copyName(item)).toBe("Shiny Unusual Party Hat");
		expect(copyMarks(item)).toEqual(["Unusual Effect: Burning Flames"]);
	});

	test("an item in a giveaway or the lottery has the same words", () => {
		const item: Pick<CasinoItem, "name" | "shiny" | "unusual"> = {
			name: "Party Hat",
			shiny: true,
			unusual: { id: 13, name: "Burning Flames" },
		};
		expect(copyName(item)).toBe("Shiny Unusual Party Hat");
		expect(copyMarks(item)).toEqual(["Unusual Effect: Burning Flames"]);
	});

	test("a renamed copy says which item it is", () => {
		const item = { customName: "Old Faithful", name: "Party Hat" };
		expect(copyName(item)).toBe('"Old Faithful"');
		expect(copyMarks(item)).toEqual(["Item: Party Hat"]);
	});

	test("a worn or broken weapon says so", () => {
		const wear = { left: 212, max: 400, name: "Field-Tested", percent: 53 };
		expect(copyMarks({ name: "Minigun", wear })).toEqual(["53% left"]);
		expect(
			copyMarks({
				name: "Minigun",
				wear: { left: 0, max: 400, name: "Broken", percent: 0 },
			})
		).toEqual(["Broken"]);
	});
});
