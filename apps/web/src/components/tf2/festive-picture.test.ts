/// <reference types="bun" />
// A weapon's picture with Festive on, alone and with Australium (#7076).
import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { GOLD_WEAPONS } from "@hype/contracts/tf2-items/gold";
import type { ClassCatalog } from "@hype/tf-stage";

import { festivePicture } from "./festive-picture";
import festivePictures from "./festive-pictures.json";
import { kitEntry } from "./gold-items";

const FOLDER = join(import.meta.dir, "../../../public/art/tf2/festive");
const ROCKETS = "backpack/weapons/w_models/w_rocketlauncher";
const SOLDIER: ClassCatalog = {
	class: "soldier",
	items: {
		18: { i: ROCKETS, m: "rl", n: "Rocket Launcher", s: "primary" },
		99: { i: "hats/w_none", m: "none", n: "Hat", s: "cosmetic" },
	},
	stock: { primary: 18 },
	v: 1,
};
const picture = (look: { australium?: boolean; festive?: boolean }) =>
	kitEntry(SOLDIER, { defindex: 18, ...look })?.i;

describe("the picture of a Festive weapon", () => {
	test("has the lights on, also in gold, and loses them again", () => {
		expect(picture({})).toBe(ROCKETS);
		expect(picture({ festive: true })).toBe(
			"/art/tf2/festive/w_rocketlauncher.webp"
		);
		expect(picture({ australium: true })).toBe(`${ROCKETS}_gold`);
		expect(picture({ australium: true, festive: true })).toBe(
			"/art/tf2/festive/w_rocketlauncher_gold.webp"
		);
	});

	test("is there for every Australium", () => {
		for (const gold of GOLD_WEAPONS) {
			expect(festivePicture(gold.picture)).toStartWith("/art/tf2/festive/");
		}
	});

	test("keeps its skin", () => {
		expect(festivePicture("https://media.titan.tf/tf2/skins/0/209.webp")).toBe(
			"/art/tf2/festive/skin-0-209.webp"
		);
	});

	test("stays as it is where TF2 has no lights", () => {
		const hat = kitEntry(SOLDIER, { defindex: 99, festive: true });
		expect(hat?.i).toBe("hats/w_none");
		const skin = "https://media.titan.tf/tf2/skins/99999/209.webp";
		expect(festivePicture(skin)).toBe(skin);
	});

	test("every picture in the list is there, and no other", () => {
		const files = readdirSync(FOLDER).map((file) => file.slice(0, -5));
		expect(files.sort()).toEqual([...festivePictures].sort());
	});
});
