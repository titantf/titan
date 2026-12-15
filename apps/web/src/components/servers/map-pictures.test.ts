import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";

import {
	MAP_PICTURES,
	mapBackdrop,
	mapBaseName,
	mapFileName,
	mapPicture,
} from "./map-pictures";
import { STOCK_MAP_PICTURES } from "./stock-map-pictures";

describe("mapBaseName", () => {
	test("drops the folder, the mode prefix and the suffixes", () => {
		expect(mapBaseName("ctf_2fort")).toBe("2fort");
		expect(mapBaseName("ctf_2fort_invasion")).toBe("2fort");
		expect(mapBaseName("koth_harvest_final")).toBe("harvest");
		expect(mapBaseName("workshop/pl_upward.ugc123")).toBe("upward");
		expect(mapBaseName("CP_Gravelpit")).toBe("gravelpit");
		expect(mapBaseName("2fort")).toBe("2fort");
		expect(mapBaseName("")).toBe("");
	});
});

describe("mapPicture", () => {
	test("a map the site has a picture of", () => {
		expect(mapPicture("ctf_2fort")).toBe("/servers/menu/2fort-1280.webp");
		expect(mapPicture("koth_harvest_event")).toBe(
			"/arcade/farm/tf2/harvest-day-1280.webp"
		);
	});

	test("a stock map: the game's map select picture, by its full name", () => {
		expect(mapPicture("pl_badwater")).toBe("/servers/stock/pl_badwater.webp");
		expect(mapPicture("workshop/cp_dustbowl.ugc42")).toBe(
			"/servers/stock/cp_dustbowl.webp"
		);
		expect(mapFileName("workshop/PL_Badwater.ugc123")).toBe("pl_badwater");
	});

	test("no picture: null, so the card falls back to the mode's cover", () => {
		expect(mapPicture("pl_badwater_pro_v12")).toBeNull();
		expect(mapPicture("ctf_constructor")).toBeNull();
		expect(mapPicture(undefined)).toBeNull();
		expect(mapPicture(null)).toBeNull();
	});

	test("every picture file is there", () => {
		const stock = [...STOCK_MAP_PICTURES].map(
			(m) => `/servers/stock/${m}.webp`
		);
		expect(stock.length).toBeGreaterThan(200);
		for (const file of [...Object.values(MAP_PICTURES), ...stock]) {
			const onDisk = new URL(`../../../public${file}`, import.meta.url);
			expect(existsSync(onDisk)).toBe(true);
		}
	});
});

describe("mapBackdrop", () => {
	const none = new Map<string, string>();

	test("a staff thumbnail of the map wins", () => {
		const thumbs = new Map([["ctf_2fort", "https://cdn.example/2fort.jpg"]]);
		expect(mapBackdrop("ctf_2fort", thumbs)).toEqual({
			kind: "picture",
			src: "https://cdn.example/2fort.jpg",
		});
	});

	test("a map with a main menu picture gets it at every width", () => {
		const got = mapBackdrop("pl_upward", none);
		expect(got?.kind).toBe("menu");
		expect(got?.kind === "menu" ? got.backdrop.key : "").toBe("upward");
	});

	test("another picture of the map, else null", () => {
		expect(mapBackdrop("koth_harvest_final", none)).toEqual({
			kind: "picture",
			src: "/arcade/farm/tf2/harvest-day-1280.webp",
		});
		expect(mapBackdrop("cp_orange_zn1_winter4", none)).toBeNull();
		expect(mapBackdrop(null, none)).toBeNull();
	});
});
