/// <reference types="bun" />
// What the Auto slot window (#1772) remembers, asks the server and says.
import { describe, expect, test } from "bun:test";
import type { AutoSlotCopy } from "@hype/contracts/collection-auto-slot";

import {
	AUTO_SLOT_DEFAULTS,
	groupCopies,
	leftLine,
	parseChoices,
	previewQuery,
	shownChoices,
} from "./auto-slot-model";

const copy = (id: string, sections: string[]): AutoSlotCopy => ({
	id,
	item: {
		description: "",
		function: "",
		image: "",
		itemId: id,
		legacyId: null,
		limited: false,
		name: id,
		price: 1,
		quality: "Rare",
		sale: 0,
		type: "Emote",
	},
	owned: 2,
	sections,
	xp: 100,
});

describe("remembered choices", () => {
	test("nothing or nonsense gives the safe defaults", () => {
		for (const raw of [null, "", "nope", "null", "[]", '{"moreThan":"x"}']) {
			expect(parseChoices(raw)).toEqual(AUTO_SLOT_DEFAULTS);
		}
	});

	test("what was chosen comes back, unknown names do not", () => {
		const chosen = {
			moreThan: 0,
			never: [],
			order: "newest",
			qualities: ["Rare"],
			sections: ["type-emote"],
		} as const;
		expect(parseChoices(JSON.stringify(chosen))).toEqual({
			...chosen,
			never: [],
			qualities: ["Rare"],
			sections: ["type-emote"],
		});
		expect(
			parseChoices('{"moreThan":-4,"never":["odd"],"qualities":["Odd"]}')
		).toEqual({ ...AUTO_SLOT_DEFAULTS, moreThan: 0 });
	});
});

describe("a remembered choice with nothing left to slot", () => {
	const options = {
		qualities: [{ value: "Rare" }, { value: "Epic" }],
		sections: [{ value: "type-emote" }, { value: "cards-1" }],
	} as const;

	test("alone, everything is asked for, as the window shows", () => {
		const shown = shownChoices(
			{ ...AUTO_SLOT_DEFAULTS, qualities: ["Mythic"], sections: ["cards-2"] },
			options
		);
		expect(shown).toEqual(AUTO_SLOT_DEFAULTS);
		expect(previewQuery(shown)).toMatchObject({
			qualities: undefined,
			sections: undefined,
		});
	});

	test("the others still hold", () => {
		expect(
			shownChoices(
				{
					...AUTO_SLOT_DEFAULTS,
					moreThan: 2,
					qualities: ["Rare"],
					sections: ["cards-2", "cards-1"],
				},
				options
			)
		).toEqual({
			...AUTO_SLOT_DEFAULTS,
			moreThan: 2,
			qualities: ["Rare"],
			sections: ["cards-1"],
		});
	});
});

test("switching every rule off is said, not left out", () => {
	expect(previewQuery({ ...AUTO_SLOT_DEFAULTS, never: [] }).never).toBe("none");
	expect(previewQuery(AUTO_SLOT_DEFAULTS)).toMatchObject({
		never: "equipped,favourite,unusual,shiny,painted,changed",
		sections: undefined,
	});
});

test("an item of two sections is shown once", () => {
	const groups = groupCopies({
		copies: [copy("a", ["one", "two"]), copy("b", ["two"])],
		left: [],
		sections: [
			{ key: "one", missing: 3, title: "One" },
			{ key: "two", missing: 2, title: "Two" },
			{ key: "three", missing: 1, title: "Three" },
		],
	});
	expect(groups.map(({ copies, key }) => [key, copies.length])).toEqual([
		["one", 1],
		["two", 1],
	]);
});

test("why the rest stays", () => {
	expect(leftLine([])).toBeNull();
	expect(
		leftLine([
			{ count: 4, reason: "few" },
			{ count: 1, reason: "trade" },
		])
	).toBe("Left alone: 4 with too few copies, 1 in a trade.");
});
