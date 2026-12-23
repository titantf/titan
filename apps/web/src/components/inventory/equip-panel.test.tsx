/// <reference types="bun" />

// The equip step (#1498): which loadout, which slot, what is in it now and
// how to use it in game. Also the regression of "Broken Equip Item": the
// pickers showed raw values ("0", "16") instead of "Loadout A" and "Trail".

import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { LoadoutChoice, SlotChoice } from "./equip-target";
import { equipLabel, inGameUse, suggestSlots, wornText } from "./equip-words";
import type { ItemDef, LoadoutSlotDef, LoadoutSlotView } from "./types";

const def = (
	slot: number,
	label: string,
	group: string,
	category = group
): LoadoutSlotDef => ({ category, group, label, slot });
const TRAIL = def(16, "Trail", "Cosmetics");
const EMOTES = [def(2, "Emote 1", "Emotes"), def(18, "Emote 2", "Emotes")];
const SPRAY = def(52, "Spray 1", "Sprays");
const BUBBLES = [1, 2, 3].map((n) =>
	def(68 + n, `Chat Bubble ${n}`, "Chat Bubbles")
);
const RAGDOLLS = [
	def(82, "Death Ragdoll (you)", "Cosmetics"),
	def(83, "Death Ragdoll (kills)", "Cosmetics"),
];
const RAW_VALUE = />\s*(0|16|18)\s*</;

const ITEM: ItemDef = {
	description: "",
	function: "",
	image: "",
	itemId: "conga",
	legacyId: null,
	limited: false,
	name: "Conga",
	price: 0,
	quality: "Rare",
	sale: 0,
	type: "Emote",
	typeExplanation: null,
};
const view = (
	slot: LoadoutSlotDef,
	item: ItemDef | null = null,
	random = false
): LoadoutSlotView => ({
	...slot,
	favourite: false,
	item,
	poolSize: random ? 1 : null,
	random,
	rolled: null,
});
const render = (
	slots: LoadoutSlotDef[],
	picked: number[],
	views?: LoadoutSlotView[]
) =>
	renderToStaticMarkup(
		<SlotChoice
			onPick={() => undefined}
			picked={picked}
			slots={slots}
			views={views}
		/>
	);

describe("the loadout and slot pickers", () => {
	test("eight loadouts, the picked one pressed, the one in use named", () => {
		const html = renderToStaticMarkup(
			<LoadoutChoice active={1} onPick={() => undefined} preset={2} />
		);
		expect(html.match(/<button/g)).toHaveLength(8);
		expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
		expect(html).toContain('aria-label="Loadout B, in use"');
		expect(html).toContain("You use Loadout B now.");
		expect(html).not.toMatch(RAW_VALUE);
	});

	test("every slot says what is in it now", () => {
		const [one, two] = EMOTES;
		const html = render(
			EMOTES,
			[2],
			[view(one as LoadoutSlotDef, ITEM), view(two as LoadoutSlotDef)]
		);
		expect(html).toContain('aria-label="Emote 1: Rare Conga"');
		expect(html).toContain('aria-label="Emote 2 (empty)"');
		expect(html).toContain("Now in Emote 1: Rare Conga");
	});

	test("an item with one slot asks for no slot", () => {
		const html = render([TRAIL], [16], [view(TRAIL)]);
		expect(html).not.toContain("<button");
		expect(html).toContain("Now in Trail (empty)");
	});

	test("a death ragdoll goes on your body, your kills or both (#1485)", () => {
		const html = render(RAGDOLLS, [82, 83]);
		expect(html).toContain("Death Ragdoll (you)");
		expect(html).toContain("Death Ragdoll (kills)");
		expect(html).toContain("Use both slots");
		expect(html.match(/aria-pressed="true"/g)).toHaveLength(3);
		expect(render(EMOTES, [])).not.toContain("Use both slots");
	});
});

describe("the slot picked at first", () => {
	const [one, two] = EMOTES as [LoadoutSlotDef, LoadoutSlotDef];
	const fits = [...EMOTES, SPRAY];

	test("the only slot, or a ragdoll's own body", () => {
		expect(suggestSlots([TRAIL], undefined, "x")).toEqual([16]);
		expect(suggestSlots(RAGDOLLS, undefined, "x")).toEqual([82]);
	});

	test("the first free slot of its first group", () => {
		expect(suggestSlots(fits, [view(one, ITEM), view(two)], "x")).toEqual([18]);
		const full = [view(one, ITEM), view(two, null, true), view(SPRAY)];
		expect(suggestSlots(fits, full, "x")).toEqual([]);
		expect(suggestSlots(fits, undefined, "x")).toEqual([]);
	});

	test("the slot the item is in already", () => {
		expect(suggestSlots(fits, [view(one), view(two, ITEM)], "conga")).toEqual([
			18,
		]);
	});
});

describe("words", () => {
	test("the button says where the item goes", () => {
		const at = (picked: LoadoutSlotDef[], already = false) =>
			equipLabel({ already, picked, preset: 2 });
		expect(at([TRAIL])).toBe("Equip in Loadout C, Trail");
		expect(at([TRAIL], true)).toBe("Equipped in Loadout C, Trail");
		expect(at(RAGDOLLS)).toBe("Equip in Loadout C, both slots");
		expect(at([])).toBe("Pick a slot");
	});

	test("where an item is worn: the loadout in use first", () => {
		const worn = [
			{ label: "Emote 3", preset: 0, slot: 19 },
			{ label: "Emote 1", preset: 2, slot: 2 },
		];
		expect(wornText(worn, 0)).toBe("A, Emote 3 +1");
		expect(wornText(worn, 2)).toBe("C, Emote 1 +1");
		expect(wornText(worn.slice(0, 1), 5)).toBe("A, Emote 3");
		expect(wornText([], 0)).toBe("");
	});

	test("chat bubbles and emotes show their command", () => {
		expect(inGameUse(BUBBLES, 71)).toEqual({
			bind: 'bind f1 "sm_cb 3"',
			text: "In game: type !cb 3 in the chat, or !cb and then press 3.",
		});
		expect(inGameUse([...EMOTES, SPRAY], 18)?.bind).toBe('bind f1 "em 2"');
		expect(inGameUse([...EMOTES, SPRAY], 52)?.bind).toBe('bind f1 "sprays"');
		expect(inGameUse([TRAIL], 16)).toBeNull();
	});
});
