import { describe, expect, test } from "bun:test";

import { STILL_PICKS } from "./picks";
import {
	bestShot,
	chosenShot,
	coverAfterScrape,
	mapRef,
	mapStem,
	parsePick,
	parsePicks,
	readInfobox,
	rotationMaps,
	umcMaps,
	wikiPictureIndex,
} from "./rules";

describe("parsePick", () => {
	test("reads every kind of pick", () => {
		expect(parsePick("m", undefined)).toEqual({ kind: "auto" });
		expect(parsePick("m", 3)).toEqual({ kind: "shot", shot: 3 });
		expect(parsePick("m", "skip")).toEqual({ kind: "skip" });
		expect(parsePick("m", "preview")).toEqual({ kind: "preview" });
		expect(parsePick("m", "capture")).toEqual({ kind: "capture" });
		expect(parsePick("m", "workshop:123")).toEqual({
			id: "123",
			kind: "workshop",
			shot: null,
		});
		expect(parsePick("m", "workshop:123#2")).toEqual({
			id: "123",
			kind: "workshop",
			shot: 2,
		});
		expect(parsePick("m", "gamebanana:347594#61d15f8d30ea4.jpg")).toEqual({
			file: "61d15f8d30ea4.jpg",
			kind: "gamebanana",
			mod: "347594",
		});
		expect(parsePick("m", "gamebanana:7#a1.jpg@1650x928+0+52")).toEqual({
			crop: { height: 928, left: 0, top: 52, width: 1650 },
			file: "a1.jpg",
			kind: "gamebanana",
			mod: "7",
		});
		expect(parsePick("m", "wiki:Badlands2.png")).toEqual({
			file: "Badlands2.png",
			kind: "wiki",
		});
	});

	test("refuses a bad pick", () => {
		expect(() => parsePick("m", 0)).toThrow();
		expect(() => parsePick("m", "wiki:notes.txt")).toThrow();
		expect(() => parsePick("m", "render")).toThrow();
		expect(() => parsePick("m", "gamebanana:1#../a.jpg")).toThrow();
		expect(() => parsePick("m", "gamebanana:1#a.jpg@0x9+0+0")).toThrow();
		expect(() => parsePicks("m", [])).toThrow();
		expect(() => parsePicks("m", ["capture"])).toThrow();
	});

	test("every committed pick reads", () => {
		for (const [name, value] of Object.entries(STILL_PICKS)) {
			for (const pick of parsePicks(name, value)) {
				expect(pick.kind).not.toBe("auto");
			}
		}
	});

	test("every Machine Attacks map has two pictures, none used twice", () => {
		const lists = Object.entries(STILL_PICKS).flatMap(([name, value]) =>
			name.startsWith("mvm_ma_") ? [parsePicks(name, value)] : []
		);
		expect(lists).toHaveLength(21);
		expect(lists.every((picks) => picks.length === 2)).toBe(true);
		const all = lists.flat().map((pick) => JSON.stringify(pick));
		expect(new Set(all).size).toBe(all.length);
	});
});

describe("map names", () => {
	test("reads plain and Workshop names", () => {
		expect(mapRef(" CP_Badlands ")).toEqual({
			name: "cp_badlands",
			workshopId: null,
		});
		expect(mapRef("workshop/pl_polar.ugc2628069759")).toEqual({
			name: "pl_polar",
			workshopId: "2628069759",
		});
		expect(mapRef("workshop_2628069759")).toEqual({
			name: "workshop_2628069759",
			workshopId: "2628069759",
		});
		expect(mapRef("workshop/2628069759")).toBeNull();
		expect(mapRef("../etc")).toBeNull();
	});

	test("reads a rotation file", () => {
		const text = "// comment\nmvm_decoy\n\n  mvm_bigrock // stock\n";
		expect(rotationMaps(text).map((r) => r.name)).toEqual([
			"mvm_decoy",
			"mvm_bigrock",
		]);
	});

	test("reads a UMC cycle, Workshop ids of commented entries too", () => {
		const text = [
			'"umc_mapcycle"',
			"{",
			'    "Recently Added"',
			"    {",
			'        "workshop_3239201271" { "display" "gg_badworks_v18 (Gun Game)" }',
			'        "cp_dustbowl" {}',
			'    //     "workshop_2628069759" { "display" "pl_polar" }',
			"    }",
			"}",
		].join("\n");
		const umc = umcMaps(text);
		expect(umc.live.map((r) => r.name)).toEqual([
			"gg_badworks_v18",
			"cp_dustbowl",
		]);
		expect(umc.workshop.get("pl_polar")).toBe("2628069759");
		expect(umc.workshop.get("gg_badworks_v18")).toBe("3239201271");
	});

	test("strips version tokens", () => {
		expect(mapStem("koth_teien_rc6")).toBe("koth_teien");
		expect(mapStem("koth_lakeside_final")).toBe("koth_lakeside");
		expect(mapStem("cp_badlands")).toBe("cp_badlands");
		expect(mapStem("cp_degrootkeep_xmas")).toBe("cp_degrootkeep_xmas");
	});
});

describe("TF2 Wiki", () => {
	const infobox =
		"{{Map infobox\n  | map-status = official\n  | map-file-name = cp_badlands\n  | map-image = Badlands2.png\n}}";

	test("reads the infobox", () => {
		expect(readInfobox(infobox)).toEqual({
			image: "Badlands2.png",
			names: ["cp_badlands"],
		});
		expect(
			readInfobox(infobox.replace("Badlands2.png", "Poster Coal Town.png"))
				.image
		).toBeNull();
		expect(readInfobox("no infobox")).toEqual({ image: null, names: [] });
	});

	test("finds a picture by name, then by a stem only one page has", () => {
		const find = wikiPictureIndex([
			{ image: "Badlands2.png", names: ["cp_badlands"] },
			{ image: "Lakeside.png", names: ["koth_lakeside_final"] },
			{ image: "A.png", names: ["pl_twin_b1"] },
			{ image: "B.png", names: ["pl_twin_b2"] },
		]);
		expect(find("cp_badlands")).toBe("Badlands2.png");
		expect(find("koth_lakeside_rc2")).toBe("Lakeside.png");
		expect(find("pl_twin_b1")).toBe("A.png");
		expect(find("pl_twin_b3")).toBeNull();
		expect(find("ctf_nothing")).toBeNull();
	});
});

const cover = (id: string, kind: string, file = id) => ({
	id,
	kind,
	status: "approved",
	url: `https://media.test/maps/x/${file}.webp`,
});

describe("choices", () => {
	test("takes the widest screen-shaped screenshot", () => {
		expect(
			bestShot([
				{ height: 1080, shot: 1, width: 1920 },
				{ height: 1440, shot: 2, width: 2560 },
				{ height: 2000, shot: 3, width: 3000 },
			])?.shot
		).toBe(2);
		expect(bestShot([{ height: 720, shot: 1, width: 1024 }])).toBeNull();
	});

	test("takes a screenshot picked by hand in any shape or size (#5305)", () => {
		const small = [{ height: 768, shot: 2, width: 1024 }];
		expect(chosenShot(small, true)?.shot).toBe(2);
		expect(chosenShot(small, false)).toBeNull();
		expect(chosenShot([], true)).toBeNull();
	});

	test("a staff cover or upload wins over a scraped shot", () => {
		const shots = [
			cover("s", "scraped"),
			cover("u", "upload"),
			cover("p", "spectator"),
		];
		expect(coverAfterScrape("p", shots, "s")).toBeNull();
		expect(coverAfterScrape(null, shots, "s")).toBe("u");
		expect(coverAfterScrape("u", shots, "s")).toBeNull();
		const views = shots.filter((s) => s.kind !== "upload");
		expect(coverAfterScrape(null, views, "s")).toBe("p");
		const two = [cover("newer", "scraped"), cover("s", "scraped")];
		expect(coverAfterScrape(null, two, "s")).toBe("s");
		const scraped = [cover("s", "scraped")];
		expect(coverAfterScrape(null, scraped, "s")).toBe("s");
		expect(coverAfterScrape("s", scraped, "s")).toBeNull();
		expect(coverAfterScrape("old", [], "s")).toBe("s");
	});

	test("a menu picture gives way to a scraped view", () => {
		const shots = [cover("s", "scraped"), cover("m", "upload", "menu")];
		expect(coverAfterScrape(null, shots, "s")).toBe("s");
		expect(coverAfterScrape("m", shots, "s")).toBe("s");
	});

	test("a hand pick wins from a drawn still, not from an upload (#5232)", () => {
		const drawn = [cover("p", "spectator"), cover("s", "scraped")];
		expect(coverAfterScrape("p", drawn, "s", true)).toBe("s");
		expect(coverAfterScrape(null, drawn, "s", true)).toBe("s");
		expect(coverAfterScrape("s", drawn, "s", true)).toBeNull();
		const staff = [cover("u", "upload"), ...drawn];
		expect(coverAfterScrape("u", staff, "s", true)).toBeNull();
		expect(coverAfterScrape("p", staff, "s", true)).toBe("u");
		const menu = [cover("m", "upload", "menu"), ...drawn];
		expect(coverAfterScrape("m", menu, "s", true)).toBe("s");
	});
});
