import { afterEach, describe, expect, test } from "bun:test";
import { Color, RepeatWrapping, SRGBColorSpace, TextureLoader } from "three";

import type { StageKit } from "../src/kit";
import { LIGHTS } from "../src/lighting";
import { isTeamId, TEAM_COLORS, TEAM_IDS } from "../src/team";
import {
	createTeamSkins,
	materialKey,
	skinIndexSchema,
} from "../src/team-skins";

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
});

/** Serves `<base>/skins/blu.json` as `body`, or a 404 for null. */
function serveSkins(base: string, body: unknown) {
	globalThis.fetch = ((url: string) =>
		Promise.resolve(
			url === `${base}/skins/blu.json` && body !== null
				? Response.json(body)
				: new Response("missing", { status: 404 })
		)) as typeof fetch;
}

// Only what team skins take from three.
const kit = {
	THREE: { Color, RepeatWrapping, SRGBColorSpace, TextureLoader },
} as unknown as StageKit;

describe("team skins", () => {
	test("the teams and their colours", () => {
		expect(TEAM_IDS).toEqual(["red", "blu"]);
		expect(TEAM_COLORS).toEqual({ blu: "#5885a2", red: "#b8383b" });
		expect(isTeamId("blu")).toBe(true);
		expect(isTeamId("blue")).toBe(false);
	});

	test("a material is known by its TF2 path, however it is written", () => {
		expect(materialKey("models/player/soldier/soldier_red")).toBe(
			"models/player/soldier/soldier_red"
		);
		expect(
			materialKey("Materials\\Models\\Player\\Soldier\\Soldier_Red.vmt")
		).toBe("models/player/soldier/soldier_red");
	});

	test("reads the index skins.py writes", () => {
		const index = skinIndexSchema.parse({
			materials: {
				"models/player/items/scout/cap_red": { tint: "#5885a2" },
				"models/player/soldier/soldier_red": {
					map: "models/player/soldier/soldier_blue",
				},
			},
			version: 1,
		});
		expect(Object.keys(index.materials)).toHaveLength(2);
		expect(
			skinIndexSchema.safeParse({
				materials: { a: { map: "x", paint: 1 } },
				version: 1,
			}).success
		).toBe(false);
	});

	test("knows whether the site has BLU skins; RED always", async () => {
		serveSkins("/with", {
			materials: { "models/player/soldier/soldier_red": { tint: "#5885a2" } },
			version: 1,
		});
		const withSkins = createTeamSkins(kit, "/with");
		expect(await withSkins.has("blu")).toBe(true);
		expect(await withSkins.skin("blu")).not.toBeNull();
		expect(await withSkins.skin("red")).toBeNull();

		serveSkins("/without", null);
		const without = createTeamSkins(kit, "/without");
		expect(await without.has("blu")).toBe(false);
		expect(await without.has("red")).toBe(true);
	});

	test("the map's own light is 2Fort noon until a map says otherwise", () => {
		const { name: _map, ...mapLight } = LIGHTS.map;
		const { name: _noon, ...noon } = LIGHTS.noon;
		expect(mapLight).toEqual(noon);
	});
});
