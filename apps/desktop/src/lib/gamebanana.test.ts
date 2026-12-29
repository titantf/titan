/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	browseArgs,
	cardFigures,
	installedText,
	isModsItem,
	type ModCard,
	modFigures,
	modIdOf,
	modStatus,
	modsOf,
} from "./gamebanana";

const card = (id: number, name = `mod ${id}`): ModCard => ({
	added: 0,
	author: "",
	category: "",
	downloads: 0,
	id,
	licence: "",
	likes: 0,
	name,
	picture: null,
	updated: 0,
	views: 0,
});

describe("addresses", () => {
	test("the list and a mod's own page", () => {
		expect(isModsItem("mods")).toBe(true);
		expect(isModsItem("mods/25900")).toBe(true);
		expect(isModsItem("mvm-upgrades")).toBe(false);
		expect(modIdOf("mods/25900")).toBe(25_900);
	});

	test("anything else under it is the list", () => {
		for (const item of ["mods", "mods/", "mods/0", "mods/x", "mods/1/2"]) {
			expect(modIdOf(item), item).toBeNull();
		}
	});
});

describe("browsing", () => {
	test("a search leaves out the category and the order", () => {
		const view = { category: 298, query: " rocket ", sort: "newest" } as const;
		expect(browseArgs(view, 2)).toEqual({ page: 2, query: "rocket" });
	});

	test("one letter is no search yet", () => {
		const view = { category: 298, query: "r", sort: "newest" } as const;
		expect(browseArgs(view, 1)).toEqual({
			category: 298,
			page: 1,
			sort: "newest",
		});
	});

	test("a mod that moved to the next page is listed once", () => {
		const pages = [
			{ mods: [card(1), card(2)], more: true, page: 1 },
			{ mods: [card(2), card(3)], more: false, page: 2 },
		];
		expect(modsOf(pages).map((mod) => mod.id)).toEqual([1, 2, 3]);
	});
});

describe("words", () => {
	test("downloads and licence, or likes where downloads aren't given", () => {
		const licence = "CC BY 4.0";
		expect(cardFigures({ downloads: 753, licence, likes: 31 })).toBe(
			"753 downloads · CC BY 4.0"
		);
		expect(cardFigures({ downloads: 1, licence: "", likes: 31 })).toBe(
			"1 download"
		);
		expect(cardFigures({ downloads: null, licence: "", likes: 31 })).toBe(
			"31 likes"
		);
	});

	test("a list row has a line for each, and none for no licence", () => {
		const licence = "CC BY 4.0";
		expect(modFigures({ downloads: 753, licence, likes: 31 })).toEqual([
			"753 downloads",
			licence,
		]);
		expect(modFigures({ downloads: null, licence: "", likes: 1 })).toEqual([
			"1 like",
		]);
	});

	test("says what an install did", () => {
		const done = {
			key: "gamebanana-1",
			kind: "installed",
			turnedOff: [] as string[],
			upToDate: false,
			version: "",
		} as const;
		expect(installedText("A", done)).toBe("A is installed.");
		expect(installedText("A", { ...done, turnedOff: ["toonhud"] })).toBe(
			"A is installed. Turned off: toonhud."
		);
		expect(installedText("A", { ...done, savedEdits: 1 })).toBe(
			"A is installed. Your version of 1 file is in its #your-edits folder."
		);
		expect(installedText("A", { ...done, upToDate: true })).toBe(
			"A is up to date."
		);
	});

	test("the state of a mod", () => {
		const update = { fileId: 2, id: 1 };
		expect(modStatus(undefined, undefined)).toBe("not_installed");
		expect(modStatus({ enabled: false }, update)).toBe("disabled");
		expect(modStatus({ enabled: true }, update)).toBe("outdated");
		expect(modStatus({ enabled: true }, undefined)).toBe("installed");
	});
});
