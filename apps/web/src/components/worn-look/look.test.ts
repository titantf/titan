import { describe, expect, test } from "bun:test";
import type { WornManifest } from "./look";
import { paintHex, resolveLook, wornMode } from "./look";

const manifest: WornManifest = {
	classes: {
		heavy: { model: "m/heavy.glb" },
		soldier: { model: "m/soldier.glb" },
	},
	items: {
		"378": {
			bodygroups: { hat: 1 },
			models: { heavy: "m/cap-heavy.glb", soldier: "m/cap-soldier.glb" },
			paintable: true,
		},
		"940": { models: { soldier: "m/shades.glb" } },
	},
	version: 1,
};
const url = "/assets/tf2/9000/manifest.json";

describe("resolveLook", () => {
	test("class model and items, relative to the manifest", () => {
		expect(
			resolveLook(manifest, url, {
				class: "soldier",
				items: [
					{ def: 378, paint: 0xe6_e6_e6 },
					{ def: 940, paint: 0x12_34_56 },
				],
				team: "blu",
			})
		).toEqual({
			bodygroups: { hat: 1 },
			effect: undefined,
			items: [
				{ paint: "e6e6e6", url: "/assets/tf2/9000/m/cap-soldier.glb" },
				// not paintable: the paint is dropped
				{ paint: undefined, url: "/assets/tf2/9000/m/shades.glb" },
			],
			player: "/assets/tf2/9000/m/soldier.glb",
			team: "blu",
		});
	});

	test("skips unknown items and items with no model for the class", () => {
		const look = resolveLook(manifest, url, {
			class: "heavy",
			items: [{ def: 1 }, { def: 940 }, { def: 378 }],
		});
		expect(look?.items.map((i) => i.url)).toEqual([
			"/assets/tf2/9000/m/cap-heavy.glb",
		]);
		expect(look?.team).toBe("red");
	});

	test("the first worn effect the manifest knows plays", () => {
		const withFx: WornManifest = {
			...manifest,
			effects: { "13": { name: "Burning Flames" } },
		};
		const look = resolveLook(withFx, url, {
			class: "soldier",
			items: [
				{ def: 940, effect: 999 },
				{ def: 378, effect: 13 },
				{ def: 1, effect: 13 },
			],
		});
		expect(look?.effect).toEqual({ base: "/assets/tf2/9000/", id: 13 });
		// no effect table: nothing plays
		expect(
			resolveLook(manifest, url, {
				class: "soldier",
				items: [{ def: 378, effect: 13 }],
			})?.effect
		).toBeUndefined();
	});

	test("a class with no model gives null", () => {
		expect(resolveLook(manifest, url, { class: "spy", items: [] })).toBeNull();
	});
});

describe("paintHex", () => {
	test("pads to six digits", () => {
		expect(paintHex(0x00_ff_00)).toBe("00ff00");
		expect(paintHex(0)).toBe("000000");
	});
	test("out of range gives no paint", () => {
		expect(paintHex(undefined)).toBeUndefined();
		expect(paintHex(-1)).toBeUndefined();
		expect(paintHex(0x1_00_00_00)).toBeUndefined();
		expect(paintHex(1.5)).toBeUndefined();
	});
});

describe("wornMode", () => {
	test("live only with a model, WebGL and outside lists", () => {
		expect(
			wornMode({ hasModel: true, hasStill: true, inList: false, webgl: true })
		).toBe("live3d");
		expect(
			wornMode({ hasModel: true, hasStill: true, inList: true, webgl: true })
		).toBe("still");
		expect(
			wornMode({ hasModel: true, hasStill: false, inList: false, webgl: false })
		).toBe("image");
		expect(
			wornMode({ hasModel: false, hasStill: true, inList: false, webgl: true })
		).toBe("still");
	});
});
