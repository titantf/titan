/// <reference types="bun" />
// A Titan+ perk's dialog in the shop sets the perk itself (#1525).
import { describe, expect, test } from "bun:test";

import { IN_GAME } from "@/components/loadout/plus-fields";

import { perkControl } from "./perk-control";
import { SITE_PERK_ITEMS } from "./site-shop";

describe("the control of a Titan+ perk in the shop", () => {
	test("every perk but the badge has one", () => {
		const without = SITE_PERK_ITEMS.filter(
			({ perk }) => perkControl(perk.title) === null
		);
		expect(without.map(({ perk }) => perk.title)).toEqual(["Titan+ badge"]);
	});
	test("an in-game perk names settings the in-game card has", () => {
		const known = IN_GAME.map(({ key }) => key);
		const used = SITE_PERK_ITEMS.flatMap(({ perk }) => {
			const control = perkControl(perk.title);
			return control?.card === "in-game" ? control.keys : [];
		});
		// Every setting of the card is set by exactly one perk.
		expect([...used].sort()).toEqual([...known].sort());
	});
	test("a title that is no perk has none", () => {
		expect(perkControl("Pets")).toBeNull();
	});
});
