/// <reference types="bun" />

// A loadout card has the slots where TF2's own loadout screen has them
// (#7054): weapons left, cosmetics right, each in the game's order.

import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { LoadoutStage } from "../loadout-stage";
import type { LoadoutPayload } from "./loadout-payload";
import { shownSlots } from "./loadout-tiles";

const LEFT = /col-start-1[^>]*data-loadout-side="weapons">guns/;
const RIGHT = /col-start-3[^>]*data-loadout-side="cosmetics">hats/;

const payload = (
	cls: LoadoutPayload["class"],
	items: LoadoutPayload["items"],
	random?: LoadoutPayload["random"]
): LoadoutPayload => ({
	class: cls,
	held: "melee",
	items,
	...(random ? { random } : {}),
	schemaVersion: 1,
});

const ids = (slots: readonly { id: string }[]) => slots.map(({ id }) => id);

describe("the slots of a loadout card", () => {
	test("a Soldier has three on each side, the empty ones too", () => {
		const { cosmetics, taunts, weapons } = shownSlots(
			payload("soldier", [
				{ defindex: 6, slot: "melee" },
				{ defindex: 378, slot: "cosmetic" },
			])
		);
		expect(ids(weapons)).toEqual(["primary", "secondary", "melee"]);
		expect(weapons.map(({ item }) => item?.defindex)).toEqual([
			undefined,
			undefined,
			6,
		]);
		expect(ids(cosmetics)).toEqual(["cosmetic1", "cosmetic2", "cosmetic3"]);
		expect(taunts).toEqual([]);
	});

	test("a Spy has his watch last and no primary", () => {
		const { weapons } = shownSlots(
			payload("spy", [
				{ defindex: 30, slot: "pda2" },
				{ defindex: 4, slot: "melee" },
				{ defindex: 24, slot: "secondary" },
			])
		);
		expect(ids(weapons)).toEqual(["secondary", "melee", "pda2"]);
	});

	test("a random slot keeps its place and shows no item", () => {
		const { weapons } = shownSlots(
			payload("engineer", [], [{ from: "all", items: [], slot: "secondary" }])
		);
		expect(weapons.map(({ random }) => random)).toEqual([false, true, false]);
		expect(weapons[1]?.item).toBeUndefined();
	});

	test("only the taunts in use are there", () => {
		const { taunts } = shownSlots(
			payload("heavy", [{ defindex: 1157, place: 3, slot: "taunt" }])
		);
		expect(ids(taunts)).toEqual(["taunt3"]);
	});
});

describe("the layout", () => {
	test("both sides are as wide as each other, with the merc between", () => {
		const html = renderToStaticMarkup(
			<LoadoutStage cosmetics="hats" side="26%" weapons="guns">
				merc
			</LoadoutStage>
		);
		expect(html).toContain("grid-template-columns:26% minmax(0,1fr) 26%");
		expect(html).toMatch(LEFT);
		expect(html).toMatch(RIGHT);
	});
});
