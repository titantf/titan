/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import type { Hud } from "./huds";
import {
	afterHud,
	hudIsOn,
	hudName,
	hudSource,
	makesRoom,
	splitHuds,
} from "./huds";

const hud = (
	name: string,
	enabled: boolean,
	pack: string | null = null
): Hud => ({
	enabled,
	fileCount: 3,
	name,
	pack,
	size: 1024 * 1024,
});
const PACKS = [{ key: "mysthud", name: "mysthud" }];
const FROM_GAMEBANANA: Hud = {
	...hud("gamebanana-502", true),
	source: {
		author: "papercut",
		fileId: 1,
		id: 502,
		licence: "",
		name: "Quiet Menu HUD",
		picture: null,
		url: "https://gamebanana.com/mods/502",
		version: "",
	},
};

const MADE_HERE: Hud = { ...hud("night-shift-hud", true), made: "Night Shift" };

describe("huds", () => {
	test("names come from Downloads, else from the folder or VPK", () => {
		expect(hudName(hud("titan-mysthud", true, "mysthud"), PACKS)).toBe(
			"mysthud"
		);
		expect(hudName(hud("rayshud", true), PACKS)).toBe("rayshud");
		expect(hudName(hud("packed_dir.vpk", true), PACKS)).toBe("packed");
		expect(hudName(FROM_GAMEBANANA, PACKS)).toBe("Quiet Menu HUD");
		expect(hudName(MADE_HERE, PACKS)).toBe("Night Shift");
	});

	test("the first enabled HUD is in use, the rest are on or parked", () => {
		const [a, b, c] = [hud("a", true), hud("b", true), hud("c", false)];
		expect(splitHuds([a, b, c])).toEqual({
			alsoOn: [b],
			inUse: a,
			parked: [c],
		});
		expect(splitHuds([])).toEqual({ alsoOn: [], inUse: null, parked: [] });
	});

	test("says which ones were turned off", () => {
		expect(hudIsOn("rayshud", [])).toBe("rayshud is on.");
		expect(hudIsOn("rayshud", ["a", "b"])).toBe(
			"rayshud is on. Turned off: a, b."
		);
	});

	test("says what TF2 shows once a HUD has gone (#5670)", () => {
		expect(afterHud([])).toBe(
			"TF2 shows its own HUD the next time the game starts."
		);
		expect(afterHud(["rayshud", "toonhud"])).toBe(
			"TF2 uses rayshud the next time the game starts."
		);
	});

	test("says which ones make room", () => {
		expect(makesRoom([])).toEqual([]);
		expect(makesRoom(["toonhud"])[0]?.title).toBe("toonhud is in use now");
		expect(makesRoom(["a", "b"])[0]?.title).toBe("a, b are in use now");
	});

	test("says where it came from", () => {
		expect(hudSource(hud("titan-mysthud", true, "mysthud"))).toStartWith(
			"From Downloads"
		);
		expect(hudSource(hud("x", true))).toStartWith(
			"Found in your custom folder"
		);
		expect(hudSource(FROM_GAMEBANANA)).toStartWith("From GameBanana");
		expect(hudSource(MADE_HERE)).toStartWith("Made in the builder");
	});
});
