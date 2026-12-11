import { describe, expect, test } from "bun:test";

import {
	catalogFiles,
	classFiles,
	indexFiles,
	mapFiles,
	skinFiles,
} from "../src/asset-list";
import type { ClassCatalog } from "../src/catalog";
import type { MapsIndex } from "../src/maps";

const BASE = "/assets/tf";

describe("asset list", () => {
	test("a class names its model, stand poses, clips, clip index and catalog", () => {
		expect(classFiles(BASE, "soldier")).toEqual([
			"/assets/tf/classes/soldier.glb",
			"/assets/tf/stances/soldier.json",
			"/assets/tf/anims/soldier.glb",
			"/assets/tf/anims/soldier.json",
			"/assets/tf/items-soldier.json",
		]);
	});

	test("the index files are the maps index and the BLU skin index", () => {
		expect(indexFiles(BASE)).toEqual([
			"/assets/tf/maps/index.json",
			"/assets/tf/skins/blu.json",
		]);
	});

	test("a catalog names every model, second model, style model and icon once", () => {
		const catalog: ClassCatalog = {
			class: "sniper",
			items: {
				"56": {
					i: "backpack/weapons/c_models/c_bow/c_bow",
					m: "weapons/c_models/c_bow/c_bow",
					n: "The Huntsman",
					s: "primary",
					x: "weapons/c_models/c_bow/c_quiver",
				},
				"30": {
					m: "models/player/items/sniper/hat.mdl",
					n: "Hat",
					s: "cosmetic",
					st: { "1": { m: "player/items/sniper/hat_style" }, "2": {} },
				},
				"31": { m: "weapons/c_models/c_bow/c_bow", n: "Again", s: "primary" },
			},
			stock: {},
			v: 1,
		};
		expect(catalogFiles(BASE, catalog).sort()).toEqual([
			"/assets/tf/icons/backpack/weapons/c_models/c_bow/c_bow.webp",
			"/assets/tf/models/player/items/sniper/hat.glb",
			"/assets/tf/models/player/items/sniper/hat_style.glb",
			"/assets/tf/models/weapons/c_models/c_bow/c_bow.glb",
			"/assets/tf/models/weapons/c_models/c_bow/c_quiver.glb",
		]);
	});

	test("a skin index names each texture once", () => {
		expect(
			skinFiles(BASE, {
				materials: {
					a: { map: "models/player/soldier/soldier_blue" },
					b: { map: "models/player/soldier/soldier_blue" },
					c: {},
				},
			})
		).toEqual(["/assets/tf/skins/models/player/soldier/soldier_blue.webp"]);
	});

	test("a map names its GLB, sky faces and baked light", () => {
		const index = {
			maps: [
				{
					file: "ctf_2fort.glb",
					light: {
						atlas: "light/ctf_2fort.webp",
						probes: "light/ctf_2fort.json",
					},
					sky: {
						faces: [
							"sky/a.webp",
							"sky/a.webp",
							"sky/b.webp",
							"sky/c.webp",
							"sky/d.webp",
							"sky/e.webp",
						],
					},
				},
				{ file: "koth_viaduct.glb", sky: null },
			],
		} as unknown as MapsIndex;
		expect(mapFiles(BASE, index)).toEqual([
			"/assets/tf/maps/ctf_2fort.glb",
			"/assets/tf/maps/sky/a.webp",
			"/assets/tf/maps/sky/b.webp",
			"/assets/tf/maps/sky/c.webp",
			"/assets/tf/maps/sky/d.webp",
			"/assets/tf/maps/sky/e.webp",
			"/assets/tf/maps/light/ctf_2fort.webp",
			"/assets/tf/maps/light/ctf_2fort.json",
			"/assets/tf/maps/koth_viaduct.glb",
		]);
	});
});
