import { describe, expect, test } from "bun:test";
import type { MapInfo } from "../src/maps";
import {
	findSpot,
	mapFileUrl,
	mapsIndexSchema,
	mapsIndexUrl,
	mapUrl,
} from "../src/maps";

/** An index as tools/tf-assets/map_index.py writes it. */
const index = {
	maps: [
		{
			ambient: "#c8cae6",
			bytes: 12_345_678,
			file: "ctf_2fort.glb",
			id: "ctf_2fort",
			name: "2Fort",
			sky: {
				faces: ["px", "nx", "py", "ny", "pz", "nz"].map(
					(face) => `sky/sky_tf2_04_${face}.webp`
				),
			},
			spots: [
				{ facing: 0, id: "red-spawn", name: "RED spawn", position: [1, 0, 2] },
				{ facing: 1.5, id: "bridge", name: "Bridge", position: [0, 3, -4] },
			],
			sun: { color: "#d8cfc2", direction: [0.2, -0.9, 0.3] },
			unit: 0.0254,
		},
		{
			ambient: "#808080",
			bytes: 1000,
			file: "cp_dustbowl.glb",
			id: "cp_dustbowl",
			name: "Dustbowl",
			sky: null,
			spots: [{ facing: 0, id: "a", name: "A", position: [0, 0, 0] }],
			sun: { color: "#ffffff", direction: [0, -1, 0] },
		},
	],
	version: 1,
};

describe("mapsIndexSchema", () => {
	test("reads the index sfm-maps writes, unit optional", () => {
		const parsed = mapsIndexSchema.parse(index);
		expect(parsed.maps).toHaveLength(2);
		expect(parsed.maps[0]?.unit).toBe(0.0254);
		expect(parsed.maps[1]?.unit).toBeUndefined();
		expect(parsed.maps[1]?.sky).toBeNull();
	});

	test("refuses a broken index", () => {
		const [first] = index.maps;
		const broken = [
			{ ...index, version: 2 },
			{ ...index, maps: [{ ...first, file: "/etc/ctf_2fort.glb" }] },
			{ ...index, maps: [{ ...first, file: "../ctf_2fort.glb" }] },
			{ ...index, maps: [{ ...first, file: "https://x.example/a.glb" }] },
			{ ...index, maps: [{ ...first, sky: { faces: ["a", "b"] } }] },
			{ ...index, maps: [{ ...first, spots: [] }] },
			{ ...index, maps: [{ ...first, ambient: "grey" }] },
		];
		for (const entry of broken) {
			expect(mapsIndexSchema.safeParse(entry).success).toBe(false);
		}
	});
});

describe("map URLs and spots", () => {
	const { maps } = mapsIndexSchema.parse(index);
	const twoFort = maps[0] as MapInfo;

	test("paths in the index are under maps/", () => {
		expect(mapsIndexUrl("/assets/tf")).toBe("/assets/tf/maps/index.json");
		expect(mapUrl("/assets/tf", twoFort)).toBe("/assets/tf/maps/ctf_2fort.glb");
		expect(mapFileUrl("/assets/tf", "sky/a.webp")).toBe(
			"/assets/tf/maps/sky/a.webp"
		);
	});

	test("finds a spot, or says what is missing", () => {
		const found = findSpot(maps, { id: "ctf_2fort", spot: "bridge" });
		expect(typeof found === "string" ? found : found.spot.name).toBe("Bridge");
		expect(findSpot(maps, { id: "pl_upward", spot: "a" })).toContain(
			"pl_upward"
		);
		expect(findSpot(maps, { id: "ctf_2fort", spot: "roof" })).toContain("roof");
	});
});
