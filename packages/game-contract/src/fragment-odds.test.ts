// Supply fragment consumable odds: the derived roll table covers each rarity's
// share exactly, and the player docs (economy/chests.mdx) show the same numbers.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	FRAGMENT_CONSUMABLE_ODDS,
	FRAGMENT_CONSUMABLE_RARITY,
	FRAGMENT_CONSUMABLE_ROLL_SPACE,
	FRAGMENT_ROLLS,
	ITEM_RARITY_ORDER,
} from "./index";

const DOCS = readFileSync(
	join(
		import.meta.dir,
		"../../../apps/fumadocs/content/docs/economy/chests.mdx"
	),
	"utf8"
).replace(/\s+/gu, " ");

/** Rarity of a roll in `1..ROLL_SPACE`, the way the server reads the table. */
const rarityOf = (roll: number) =>
	(
		FRAGMENT_CONSUMABLE_RARITY.find((r) => roll >= r.min) ??
		FRAGMENT_CONSUMABLE_RARITY.at(-1)
	)?.quality;

const shareOf = (quality: string) =>
	FRAGMENT_CONSUMABLE_ODDS.find((o) => o.quality === quality)?.perMillion ?? 0;

/** Chance that a fragment with `[min, max]` consumable rolls holds at least one `quality`. */
function perFragment(rolls: readonly [number, number], quality: string) {
	const p = shareOf(quality) / FRAGMENT_CONSUMABLE_ROLL_SPACE;
	const [min, max] = rolls;
	let sum = 0;
	for (let n = min; n <= max; n += 1) {
		sum += 1 - (1 - p) ** n;
	}
	return sum / (max - min + 1);
}

describe("fragment consumable odds", () => {
	test("shares add up to the whole roll space", () => {
		const total = FRAGMENT_CONSUMABLE_ODDS.reduce(
			(s, o) => s + o.perMillion,
			0
		);
		expect(total).toBe(FRAGMENT_CONSUMABLE_ROLL_SPACE);
	});

	test("rarest first, every rarity known and never Titanium", () => {
		const ranks = FRAGMENT_CONSUMABLE_ODDS.map((o) =>
			ITEM_RARITY_ORDER.indexOf(o.quality as (typeof ITEM_RARITY_ORDER)[number])
		);
		expect(ranks.every((r) => r >= 0)).toBe(true);
		expect([...ranks].sort((a, b) => b - a)).toEqual(ranks);
		expect(ranks).not.toContain(ITEM_RARITY_ORDER.indexOf("Titanium"));
	});

	test("each rarity owns exactly its share of rolls", () => {
		for (const { perMillion, quality } of FRAGMENT_CONSUMABLE_ODDS) {
			const row = FRAGMENT_CONSUMABLE_RARITY.find((r) => r.quality === quality);
			const above = FRAGMENT_CONSUMABLE_RARITY.indexOf(row as never) - 1;
			const top =
				above < 0
					? FRAGMENT_CONSUMABLE_ROLL_SPACE
					: (FRAGMENT_CONSUMABLE_RARITY[above]?.min ?? 0) - 1;
			const bottom = row?.min === 0 ? 1 : (row?.min ?? 0);
			expect(top - bottom + 1).toBe(perMillion);
			expect(rarityOf(top)).toBe(quality);
			expect(rarityOf(bottom)).toBe(quality);
		}
	});

	test("Exotic is 1 in 222 rolls, five times the legacy 0.09%", () => {
		expect(shareOf("Exotic")).toBe(4500);
		expect(rarityOf(FRAGMENT_CONSUMABLE_ROLL_SPACE - 500)).toBe("Exotic");
		expect(rarityOf(FRAGMENT_CONSUMABLE_ROLL_SPACE - 4999)).toBe("Exotic");
		expect(rarityOf(FRAGMENT_CONSUMABLE_ROLL_SPACE - 5000)).toBe("Mythic");
	});
});

describe("player docs match the odds", () => {
	test("every rarity row shows its chance and 1-in figure", () => {
		for (const { perMillion, quality } of FRAGMENT_CONSUMABLE_ODDS) {
			const pct = `${perMillion / 10_000}%`;
			const oneIn = Math.round(
				FRAGMENT_CONSUMABLE_ROLL_SPACE / perMillion
			).toLocaleString("en-US");
			expect(DOCS).toContain(`| **${quality}** | ${pct} | ${oneIn} |`);
		}
	});

	test("per-fragment Exotic figures", () => {
		const oneIn = (rolls: readonly [number, number]) =>
			Math.round(1 / perFragment(rolls, "Exotic") / 10) * 10;
		const drop = oneIn(FRAGMENT_ROLLS.Chest_SupplyDrop_Fragment.consumables);
		const chest = oneIn(FRAGMENT_ROLLS.Chest_SupplyChest_Fragment.consumables);
		expect(DOCS).toContain(`1 in ${drop} Supply Drop Fragments`);
		expect(DOCS).toContain(`1 in ${chest} Supply Chest Fragments`);
	});
});
