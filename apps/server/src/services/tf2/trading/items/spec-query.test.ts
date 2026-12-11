// The MongoDB filters of the item matching rule: the exact filter objects,
// and that they agree with specSatisfies (@hype/contracts/tf2-trading/match)
// on stored items and stored requirements.
import { describe, expect, test } from "bun:test";
import type { ItemSpec } from "@hype/contracts/tf2-trading/item-spec";
import { SPEC_ATTRIBUTES } from "@hype/contracts/tf2-trading/item-spec";
import { specSatisfies } from "@hype/contracts/tf2-trading/match";
import type { FieldFilter } from "./spec-query";
import {
	acceptsFilter,
	isOpenSearch,
	pickItemFilter,
	satisfiesFilter,
} from "./spec-query";

const CAPTAIN = 378;
const SCATTERGUN = 200;
const BURNING = 13;
const SCORCHING = 14;

describe("pickItemFilter", () => {
	test("keeps the item filter fields that are set, drops the rest", () => {
		const query = {
			class: "soldier",
			cursor: "abc",
			defindex: CAPTAIN,
			effect: undefined,
			limit: 20,
			ownerId: "0123456789abcdef01234567",
			q: "captain",
			quality: "unusual",
			side: "want",
		} as const;
		expect(pickItemFilter(query)).toEqual({
			class: "soldier",
			defindex: CAPTAIN,
			quality: "unusual",
		});
		expect(Object.keys(pickItemFilter(query))).not.toContain("effect");
	});

	test("false and 0 are values, not absences", () => {
		expect(pickItemFilter({ craftable: false, killstreak: 0 })).toEqual({
			craftable: false,
			killstreak: 0,
		});
		expect(pickItemFilter({})).toEqual({});
	});
});

describe("isOpenSearch", () => {
	test("open only without a filter field and without a name search", () => {
		expect(isOpenSearch({ filter: {} })).toBe(true);
		expect(isOpenSearch({ filter: { defindex: CAPTAIN } })).toBe(false);
		expect(isOpenSearch({ filter: { class: "scout" } })).toBe(false);
		expect(isOpenSearch({ filter: { craftable: false } })).toBe(false);
		// A name that stands for no item still narrows the list (to nothing).
		expect(isOpenSearch({ defindexes: [], filter: {} })).toBe(false);
		expect(isOpenSearch({ defindexes: [CAPTAIN], filter: {} })).toBe(false);
	});
});

describe("satisfiesFilter", () => {
	test("nothing asked, nothing filtered", () => {
		expect(satisfiesFilter("item", { filter: {} })).toEqual({});
	});

	test("every attribute the search sets, equal on the stored item", () => {
		expect(
			satisfiesFilter("item", {
				filter: {
					australium: false,
					class: "soldier",
					defindex: CAPTAIN,
					effect: BURNING,
					killstreak: 0,
					quality: "unusual",
				},
			})
		).toEqual({
			"item.classes": "soldier",
			"item.spec.australium": false,
			"item.spec.defindex": CAPTAIN,
			"item.spec.effect": BURNING,
			"item.spec.killstreak": 0,
			"item.spec.quality": "unusual",
		});
	});

	test("an empty prefix addresses the fields of an array element", () => {
		expect(
			satisfiesFilter("", { filter: { class: "scout", defindex: SCATTERGUN } })
		).toEqual({ classes: "scout", "spec.defindex": SCATTERGUN });
	});

	test("a name search stands for its defindexes", () => {
		expect(
			satisfiesFilter("item", {
				defindexes: [CAPTAIN, SCATTERGUN],
				filter: { quality: "strange" },
			})
		).toEqual({
			"item.spec.defindex": { $in: [CAPTAIN, SCATTERGUN] },
			"item.spec.quality": "strange",
		});
		expect(satisfiesFilter("item", { defindexes: [], filter: {} })).toEqual({
			"item.spec.defindex": { $in: [] },
		});
	});

	test("a defindex and a name must agree, else nothing matches", () => {
		expect(
			satisfiesFilter("item", {
				defindexes: [CAPTAIN, SCATTERGUN],
				filter: { defindex: CAPTAIN },
			})
		).toEqual({ "item.spec.defindex": CAPTAIN });
		expect(
			satisfiesFilter("item", {
				defindexes: [SCATTERGUN],
				filter: { defindex: CAPTAIN },
			})
		).toEqual({ "item.spec.defindex": { $in: [] } });
	});
});

describe("acceptsFilter", () => {
	const search = {
		filter: { defindex: CAPTAIN, effect: BURNING, quality: "unusual" },
	} as const;

	test("any: a stored requirement leaves a searched attribute open or asks for its value", () => {
		expect(acceptsFilter("item", search, "any")).toEqual({
			"item.spec.defindex": CAPTAIN,
			"item.spec.effect": { $in: [null, BURNING] },
			"item.spec.quality": { $in: [null, "unusual"] },
		});
		expect(acceptsFilter("item", { filter: {} }, "any")).toEqual({});
	});

	test("absent: attributes the item lacks must be open on the requirement", () => {
		expect(acceptsFilter("item", search, "absent")).toEqual({
			"item.spec.australium": null,
			"item.spec.craftNumber": null,
			"item.spec.craftable": null,
			"item.spec.defindex": CAPTAIN,
			"item.spec.effect": { $in: [null, BURNING] },
			"item.spec.elevatedStrange": null,
			"item.spec.festivized": null,
			"item.spec.killstreak": null,
			"item.spec.paint": null,
			"item.spec.quality": { $in: [null, "unusual"] },
		});
	});

	test("the class and the name search, as in satisfiesFilter", () => {
		expect(
			acceptsFilter(
				"item",
				{ defindexes: [CAPTAIN], filter: { class: "medic", killstreak: 0 } },
				"any"
			)
		).toEqual({
			"item.classes": "medic",
			"item.spec.defindex": { $in: [CAPTAIN] },
			"item.spec.killstreak": { $in: [null, 0] },
		});
		expect(
			acceptsFilter(
				"item",
				{ defindexes: [SCATTERGUN], filter: { defindex: CAPTAIN } },
				"any"
			)
		).toEqual({ "item.spec.defindex": { $in: [] } });
	});
});

/* ------------------- the filters agree with specSatisfies ------------------ */

const isIn = (condition: unknown): condition is { $in: unknown[] } =>
	typeof condition === "object" && condition !== null && "$in" in condition;

/** MongoDB equality: null also matches a field that is not there. */
const equals = (stored: unknown, wanted: unknown): boolean =>
	wanted === null ? stored === undefined || stored === null : stored === wanted;

/** Does a stored `{ item: { spec } }` match a filter of the kinds built here? */
function matches(stored: { item: { spec: ItemSpec } }, filter: FieldFilter) {
	return Object.entries(filter).every(([path, condition]) => {
		const field = path.replace("item.spec.", "") as keyof ItemSpec;
		const value = stored.item.spec[field];
		return isIn(condition)
			? condition.$in.some((wanted) => equals(value, wanted))
			: equals(value, condition);
	});
}

/** A concrete backpack item: every attribute it has is set. */
const concrete = (spec: ItemSpec): ItemSpec => ({
	australium: false,
	craftable: true,
	elevatedStrange: false,
	festivized: false,
	killstreak: 0,
	quality: "unique",
	...spec,
});

const CANDIDATES: readonly ItemSpec[] = [
	concrete({ defindex: CAPTAIN }),
	concrete({ defindex: CAPTAIN, effect: BURNING, quality: "unusual" }),
	concrete({ defindex: CAPTAIN, effect: SCORCHING, quality: "unusual" }),
	concrete({
		defindex: CAPTAIN,
		effect: BURNING,
		elevatedStrange: true,
		paint: 12_073_019,
		quality: "unusual",
	}),
	concrete({ craftable: false, defindex: CAPTAIN }),
	concrete({ defindex: SCATTERGUN, killstreak: 3, quality: "strange" }),
	concrete({ craftNumber: 7, defindex: SCATTERGUN, festivized: true }),
];

const REQUIREMENTS: readonly ItemSpec[] = [
	{ defindex: CAPTAIN },
	{ defindex: CAPTAIN, quality: "unusual" },
	{ defindex: CAPTAIN, effect: BURNING, quality: "unusual" },
	{ defindex: CAPTAIN, effect: BURNING },
	{ defindex: CAPTAIN, paint: 12_073_019 },
	{ craftable: true, defindex: CAPTAIN, quality: "unique" },
	{ craftable: false, defindex: CAPTAIN },
	{ defindex: CAPTAIN, elevatedStrange: true },
	{ defindex: SCATTERGUN },
	{ defindex: SCATTERGUN, killstreak: 3 },
	{ defindex: SCATTERGUN, killstreak: 0 },
	{ craftNumber: 7, defindex: SCATTERGUN },
	{ defindex: SCATTERGUN, festivized: false },
	...CANDIDATES,
];

describe("the filters and specSatisfies are one rule", () => {
	test("the pairs cover both answers and every attribute", () => {
		const answers = CANDIDATES.flatMap((candidate) =>
			REQUIREMENTS.map((requirement) => specSatisfies(candidate, requirement))
		);
		expect(answers).toContain(true);
		expect(answers).toContain(false);
		for (const attribute of SPEC_ATTRIBUTES) {
			expect(
				REQUIREMENTS.some((requirement) => requirement[attribute] !== undefined)
			).toBe(true);
		}
	});

	test("satisfiesFilter: stored items that satisfy a searched requirement", () => {
		for (const requirement of REQUIREMENTS) {
			const filter = satisfiesFilter("item", { filter: requirement });
			for (const candidate of CANDIDATES) {
				expect([
					requirement,
					candidate,
					matches({ item: { spec: candidate } }, filter),
				]).toEqual([
					requirement,
					candidate,
					specSatisfies(candidate, requirement),
				]);
			}
		}
	});

	test("acceptsFilter absent: stored requirements a concrete item satisfies", () => {
		for (const candidate of CANDIDATES) {
			const filter = acceptsFilter("item", { filter: candidate }, "absent");
			for (const requirement of REQUIREMENTS) {
				expect([
					candidate,
					requirement,
					matches({ item: { spec: requirement } }, filter),
				]).toEqual([
					candidate,
					requirement,
					specSatisfies(candidate, requirement),
				]);
			}
		}
	});

	test("acceptsFilter any: attributes the search leaves out match every requirement", () => {
		const filter = acceptsFilter(
			"item",
			{ filter: { defindex: CAPTAIN, quality: "unusual" } },
			"any"
		);
		const accepted = REQUIREMENTS.filter((requirement) =>
			matches({ item: { spec: requirement } }, filter)
		);
		// Every Team Captain requirement that is not for another quality.
		expect(accepted).toEqual(
			REQUIREMENTS.filter(
				(requirement) =>
					requirement.defindex === CAPTAIN &&
					(requirement.quality === undefined ||
						requirement.quality === "unusual")
			)
		);
		expect(accepted).toContainEqual({ defindex: CAPTAIN, paint: 12_073_019 });
		expect(accepted).toContainEqual({ craftable: false, defindex: CAPTAIN });
	});
});
