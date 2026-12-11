// The Chemistry Sets docs page quotes CHEMISTRY_RULES (copies, odds, the gem
// price, the bench size); this keeps them in step. Pure: no database.
import { describe, expect, test } from "bun:test";

import {
	CHEMISTRY_RARITIES,
	CHEMISTRY_RULES,
	oneIn,
} from "@hype/contracts/chemistry-rules";

import { doc } from "./testing/docs";

const page = doc("economy/chemistry-sets.mdx");

describe("Chemistry Sets docs quote the rule table", () => {
	test("copies per set and the bench size", () => {
		for (const rarity of CHEMISTRY_RARITIES) {
			expect(CHEMISTRY_RULES.copiesNeeded[rarity]).toBe(200);
		}
		expect(page).toContain("**200 copies**");
		expect(page).toContain("**200 of 200**");
		expect(page).toContain(`**${CHEMISTRY_RULES.maxActive} sets**`);
	});

	test("chest odds per rarity", () => {
		const { chestQuality, perMillion } = CHEMISTRY_RULES.chestDrop;
		expect(page).toContain(`**${chestQuality}** chest`);
		for (const rarity of CHEMISTRY_RARITIES) {
			expect(page).toContain(`${rarity} **${oneIn(perMillion[rarity])}**`);
		}
	});

	test("the shop set and its gem price", () => {
		const { gems, rarity } = CHEMISTRY_RULES.shop;
		expect(page).toContain(
			`A **${rarity}** set for **${gems.toLocaleString("en-US")} gems**`
		);
	});

	test("abandoning returns nothing", () => {
		expect(page).toContain("nothing is returned");
	});
});
