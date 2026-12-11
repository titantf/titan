/// <reference types="bun" />

// Regression of "Broken Equip Item": the inspect dialog's preset and slot
// pickers showed raw values ("0", "16") instead of "Loadout A" and "Trail".

import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { EquipTargetSelects, presetOptions, slotOptions } from "./equip-panel";

const TRAIL = {
	category: "Trail",
	group: "Cosmetics",
	label: "Trail",
	slot: 16,
};
const EMOTES = [
	{ category: "Emote", group: "Emotes", label: "Emote 1", slot: 2 },
	{ category: "Emote", group: "Emotes", label: "Emote 2", slot: 18 },
];
const RAW_VALUE = />\s*(?:0|16)\s*</u;
const RAW_EMOTE_VALUE = />\s*(?:2|18)\s*</u;

const render = (preset: string, slot: string | null, slots = [TRAIL]) =>
	renderToStaticMarkup(
		<EquipTargetSelects
			onPreset={() => undefined}
			onSlot={() => undefined}
			preset={preset}
			slot={slot}
			slots={slots}
		/>
	);

describe("equip target selects", () => {
	test("options carry the labels the player reads", () => {
		expect(presetOptions()[0]).toEqual({ label: "Loadout A", value: "0" });
		expect(presetOptions()).toHaveLength(8);
		expect(slotOptions([TRAIL])).toEqual([{ label: "Trail", value: "16" }]);
	});

	test("the triggers show labels, not raw values", () => {
		const html = render("0", "16");
		expect(html).toContain("Loadout A");
		expect(html).toContain("Trail");
		expect(html).not.toMatch(RAW_VALUE);
	});

	test("another preset and a multi-slot item show their own labels", () => {
		const html = render("2", "18", EMOTES);
		expect(html).toContain("Loadout C");
		expect(html).toContain("Emote 2");
		expect(html).not.toMatch(RAW_EMOTE_VALUE);
	});

	test("no slot picked yet shows the placeholder", () => {
		expect(render("0", null, EMOTES)).toContain("Select a slot");
	});
});
