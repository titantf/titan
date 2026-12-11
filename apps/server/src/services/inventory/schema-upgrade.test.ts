// Pure planners of the item schema upgrade (no database). The descriptions
// are shaped like the production catalogue: real CRLF breaks, blank lines
// that hold a space, escaped `\n` from old rows.
import { describe, expect, test } from "bun:test";

import { itemTypeExplanation } from "@hype/contracts/item-schema";

import { LEGACY_TYPE_EXPLANATIONS } from "./legacy-explanations";
import {
	lostText,
	paragraphs,
	planExplanationStrips,
	planVariantLinks,
	stripParagraphs,
} from "./schema-upgrade";

describe("planVariantLinks", () => {
	test("lowest rarity becomes the base, names match without colour codes", () => {
		const plan = planVariantLinks([
			{ _id: "a", name: "#FF0000Santa Hat", quality: "Epic", type: "Badge" },
			{ _id: "b", name: "santa hat", quality: "Common", type: "Badge" },
			{ _id: "c", name: "Santa Hat", quality: "Rare", type: "Badge" },
			{ _id: "d", name: "Lonely Hat", quality: "Rare", type: "Badge" },
		]);
		expect(plan.links).toEqual([
			{ id: "c", parentId: "b" },
			{ id: "a", parentId: "b" },
		]);
		expect(plan.families).toBe(1);
		expect(plan.ambiguous).toEqual([]);
	});

	test("one name in two types is two items, not a family", () => {
		const plan = planVariantLinks([
			{ _id: "a", name: "Allies", quality: "Common", type: "Chat Dye" },
			{ _id: "b", name: "Allies", quality: "Rare", type: "Name Dye" },
		]);
		expect(plan.links).toEqual([]);
		expect(plan.families).toBe(0);
	});

	test("two definitions of one rarity are left for staff", () => {
		const plan = planVariantLinks([
			{ _id: "a", name: "Twin", quality: "Rare", type: "Trail" },
			{ _id: "b", name: "Twin", quality: "Rare", type: "Trail" },
			{ _id: "c", name: "Twin", quality: "Epic", type: "Trail" },
		]);
		expect(plan.links).toEqual([]);
		expect(plan.ambiguous).toEqual(["Trail: Twin"]);
	});

	test("families with an existing link are not touched (idempotent)", () => {
		const plan = planVariantLinks([
			{ _id: "a", name: "Hat", quality: "Common" },
			{ _id: "b", name: "Hat", parentId: "a", quality: "Rare" },
			{ _id: "c", name: "Hat", quality: "Epic" },
		]);
		expect(plan.links).toEqual([]);
	});
});

describe("paragraphs", () => {
	test("blank lines (also ones holding spaces) separate paragraphs", () => {
		const raw = "Vocalize your death.\r\n \r\nHas a chance to play\r\na sound.";
		expect(paragraphs(raw).map((p) => p.key)).toEqual([
			"vocalize your death.",
			"has a chance to play a sound.",
		]);
		expect(paragraphs("One\\n\\nTwo").map((p) => p.key)).toEqual([
			"one",
			"two",
		]);
		expect(paragraphs("   ")).toEqual([]);
	});

	test("strip keeps the rest verbatim with the own separator", () => {
		const raw = "A.\r\n \r\nB line\r\nwraps.\r\n \r\nC.";
		expect(stripParagraphs(raw, (k) => k === "a.")).toEqual({
			after: "B line\r\nwraps.\r\n \r\nC.",
			removed: ["a."],
		});
		expect(stripParagraphs(raw, () => false)).toBeNull();
	});
});

describe("planExplanationStrips", () => {
	const CHAT =
		"Changes your chat color in-game.\r\n \r\nWhen equipped, your chat colour\r\nin-game is altered.";

	test("strips the leading explanation and keeps the item's own note", () => {
		const before = `${CHAT}\r\n \r\nSame as Ancient item rarity in Dota 2.`;
		const plan = planExplanationStrips([
			{ _id: "1", description: before, type: "Chat Dye" },
		]);
		expect(plan.strips).toEqual([
			{
				after: "Same as Ancient item rarity in Dota 2.",
				before,
				id: "1",
				removed: [
					"changes your chat color in-game.",
					"when equipped, your chat colour in-game is altered.",
				],
				type: "Chat Dye",
			},
		]);
		expect(plan.perType).toEqual({ "Chat Dye": 1 });
	});

	test("an explanation-only description becomes empty", () => {
		const plan = planExplanationStrips([
			{
				_id: "1",
				description: "Leaves behind a trail\r\nwhen you walk.",
				type: "Trail",
			},
		]);
		expect(plan.strips[0]?.after).toBe("");
	});

	test("item-specific repeated notes stay, and are reported", () => {
		const note = "This taunt effect only works when used with the Shred Alert.";
		const rows = ["1", "2", "3"].map((id) => ({
			_id: id,
			description: `Changes the sound clip of your taunt.\n \n${note}`,
			type: "Taunt Reaction",
		}));
		const plan = planExplanationStrips(rows);
		expect(plan.strips.map((s) => s.after)).toEqual([note, note, note]);
		expect(plan.repeatedKept).toEqual([
			{ count: 3, text: note.toLowerCase(), type: "Taunt Reaction" },
		]);
	});

	test("the placeholder goes only where a shared explanation shows", () => {
		const plan = planExplanationStrips([
			{ _id: "1", description: "No description.", type: "Name Tag" },
			{ _id: "2", description: "No description.", type: "Crafting Material" },
		]);
		expect(plan.strips.map((s) => s.id)).toEqual(["1"]);
		expect(plan.placeholders).toBe(1);
		expect(plan.perType).toEqual({});
	});

	test("types without a legacy explanation keep flavour text", () => {
		const plan = planExplanationStrips([
			{
				_id: "1",
				description: "Only the mighty can hold the sword.",
				type: "Weapon",
			},
			{
				_id: "2",
				description: "Only the mighty can hold the sword.",
				type: "Weapon",
			},
			{
				_id: "3",
				description: "Only the mighty can hold the sword.",
				type: "Weapon",
			},
		]);
		expect(plan.strips).toEqual([]);
	});

	test("compound types use the base type's explanation", () => {
		const plan = planExplanationStrips([
			{ _id: "1", description: "No description.", type: "Limited Name Tag" },
		]);
		expect(plan.placeholders).toBe(1);
	});

	test("no strip loses text that is not the explanation", () => {
		const plan = planExplanationStrips([
			{ _id: "1", description: `${CHAT}\n\nMine.`, type: "Chat Dye" },
			{
				_id: "2",
				description: "Vocalize your death.\\n\\nOwn line.",
				type: "Death Cry",
			},
		]);
		expect(plan.strips).toHaveLength(2);
		for (const strip of plan.strips) {
			expect(lostText(strip)).toEqual([]);
		}
	});
});

describe("legacy explanations", () => {
	test("every type with a legacy text has a shared explanation", () => {
		for (const type of Object.keys(LEGACY_TYPE_EXPLANATIONS)) {
			expect(itemTypeExplanation(type), type).not.toBeNull();
		}
	});
});
