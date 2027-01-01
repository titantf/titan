import { describe, expect, test } from "bun:test";
import { type ClassCatalog, parseScene, type TeamId } from "@hype/tf-stage";

import type { Kit } from "../loadout-kit";
import { ON_THE_SPOT } from "./sfm-mark";
import { sheetScene } from "./sfm-scene";
import { findStand, OPENING_STAND } from "./sfm-sets";
import { freshShot } from "./sfm-shots";

const CATALOG: ClassCatalog = {
	class: "soldier",
	items: {
		"205": { n: "Rocket Launcher", s: "primary" },
		"378": { n: "The Team Captain", s: "cosmetic" },
	},
	stock: {},
	v: 1,
};

/** The one merc of the film, as the stage reads him. */
function filmed(kit: Kit, team?: TeamId) {
	const scene = parseScene(
		sheetScene(
			{
				clip: undefined,
				cls: "soldier",
				effect: "",
				gaze: null,
				held: "primary",
				kit,
				light: "own",
				look: "team",
				mark: ON_THE_SPOT,
				reel: [freshShot("three-quarter")],
				stand: findStand(OPENING_STAND, []),
				team,
			},
			CATALOG
		)
	);
	return scene.mercs[0];
}

describe("sheetScene", () => {
	test("films the merc in the team he was built in", () => {
		expect(filmed({}, "blu")?.team).toBe("blu");
		expect(filmed({})?.team).toBe("red");
	});

	test("films a weapon with its war paint, lights and sheen", () => {
		const gun = {
			defindex: 205,
			festive: true,
			killstreaker: 2002,
			sheen: 3,
			skin: 200,
			wear: 2,
		} as const;
		expect(filmed({ primary: gun })?.loadout).toEqual([
			{ ...gun, slot: "primary" },
		]);
	});

	test("keeps a hat's paint and effect", () => {
		const hat = { defindex: 378, paint: 0xb8_38_3b, unusual: 13 };
		expect(filmed({ cosmetic1: hat })?.loadout).toEqual([
			{ ...hat, slot: "cosmetic" },
		]);
	});
});
