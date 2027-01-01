import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	aboutEntry,
	type CustomEntry,
	emptyText,
	filterEntries,
	fromDownloads,
	placeOf,
	TYPE_TEAM,
} from "./installs";
import {
	carryRow,
	installsView,
	rowId,
	rowKeys,
	setInstallsView,
	toggleRow,
	updateRow,
} from "./installs-view";

const entry = (patch: Partial<CustomEntry>): CustomEntry => ({
	chunks: [],
	conflicts: 0,
	contentType: "other",
	enabled: true,
	fileCount: 12,
	kind: "folder",
	modified: null,
	name: "temp",
	origin: { kind: "manual" },
	size: 100,
	...patch,
});

const SOURCE = {
	author: "therealdeal594",
	fileId: 479_947,
	id: 25_900,
	licence: "",
	name: "smiley class portraits",
	picture: null,
	url: "https://gamebanana.com/mods/25900",
	version: "",
};
const fromGameBanana = entry({
	name: "gamebanana-25900",
	origin: { kind: "gamebanana", name: SOURCE.name },
	source: SOURCE,
});

describe("what an entry is", () => {
	test("a GameBanana mod says who made it", () => {
		expect(aboutEntry(fromGameBanana)).toBe(
			"by therealdeal594, from GameBanana · 12 files"
		);
		expect(aboutEntry({ ...fromGameBanana, source: null })).toBe(
			"From GameBanana · 12 files"
		);
		expect(fromDownloads(fromGameBanana)).toBe(false);
	});

	test("where it comes from and how much it holds", () => {
		expect(aboutEntry(entry({}))).toBe("Added by hand · 12 files");
		expect(aboutEntry(entry({ fileCount: 1 }))).toBe("Added by hand · 1 file");
		expect(
			aboutEntry(entry({ origin: { kind: "titan_pack", name: "Titan Core" } }))
		).toBe("Titan Core from Downloads · 12 files");
		expect(aboutEntry(entry({ origin: { kind: "set_aside" } }))).toBe(
			"Old Titan 2 DLC, set aside · 12 files"
		);
	});

	test("a lone file or VPK has no file count", () => {
		expect(
			aboutEntry(
				entry({ fileCount: 1, kind: "file", origin: { kind: "game" } })
			)
		).toBe("Made by TF2");
		expect(aboutEntry(entry({ fileCount: 1, kind: "vpk" }))).toBe(
			"Added by hand"
		);
		expect(
			aboutEntry(entry({ chunks: ["a_000.vpk", "a_001.vpk"], kind: "vpk" }))
		).toBe("Added by hand · VPK in 3 parts");
	});

	test("only what Downloads installed is uninstalled there", () => {
		expect(fromDownloads(entry({}))).toBe(false);
		expect(
			fromDownloads(entry({ origin: { kind: "download", name: "mysthud" } }))
		).toBe(true);
	});

	test("the folder it is in", () => {
		expect(placeOf(entry({}))).toBe("tf/custom");
		expect(placeOf(entry({ enabled: false }))).toBe("tf/custom_disabled");
	});
});

test("the filters and the search work together", () => {
	const entries = [
		entry({ conflicts: 2, name: "toonhud" }),
		entry({ enabled: false, name: "RaysHUD" }),
		entry({}),
	];
	const names = (...args: [Parameters<typeof filterEntries>[1], string]) =>
		filterEntries(entries, ...args).map((e) => e.name);
	expect(names("all", "")).toEqual(["toonhud", "RaysHUD", "temp"]);
	expect(names("all", " hud ")).toEqual(["toonhud", "RaysHUD"]);
	expect(names("enabled", "hud")).toEqual(["toonhud"]);
	expect(names("disabled", "")).toEqual(["RaysHUD"]);
	expect(names("conflicts", "")).toEqual(["toonhud"]);
	expect(filterEntries([fromGameBanana], "all", "Smiley")).toHaveLength(1);
});

test("an empty list says why it is empty", () => {
	expect(emptyText(0, "disabled", "hud")).toStartWith("Nothing here yet.");
	expect(emptyText(3, "all", " zzz ")).toBe('Nothing here is called "zzz".');
	expect(emptyText(3, "disabled", "")).toBe("Nothing is turned off.");
	expect(emptyText(3, "enabled", " ")).toBe("Everything is turned off.");
	expect(emptyText(3, "conflicts", "")).toBe("No files are in conflict.");
});

test("every team colour of a type chip has its rule", () => {
	const css = readFileSync(join(import.meta.dir, "../index.css"), "utf8");
	for (const team of Object.values(TYPE_TEAM)) {
		expect(css, team).toContain(`.ln-team[data-team="${team}"] {`);
	}
});

describe("the open rows", () => {
	const on = rowId({ enabled: true, name: "temp" });
	const off = rowId({ enabled: false, name: "temp" });

	test("open, remember and close", () => {
		toggleRow(on);
		updateRow(on, { folders: new Set(["cfg"]) });
		updateRow(on, { search: "spy" });
		expect(installsView().rows.get(on)).toEqual({
			folders: new Set(["cfg"]),
			search: "spy",
		});
		expect(installsView().rows.has(off)).toBe(false);
		toggleRow(on);
		expect(installsView().rows.size).toBe(0);
	});

	test("stay open, or closed, when the entry goes to the other folder", () => {
		toggleRow(on);
		carryRow(on, off);
		expect(installsView().rows.has(off)).toBe(true);
		toggleRow(on);
		carryRow(on, off);
		expect(installsView().rows.has(off)).toBe(false);
	});

	test("a row keeps its key when it is turned off, unless two share a name", () => {
		const key = rowKeys([{ name: "hud" }, { name: "twin" }, { name: "twin" }]);
		const hud = entry({ name: "hud" });
		expect(key({ ...hud, enabled: false })).toBe(key(hud));
		const twin = entry({ name: "twin" });
		expect(key({ ...twin, enabled: false })).not.toBe(key(twin));
	});

	test("a change of the filter leaves the rest alone", () => {
		setInstallsView({ query: "hud" });
		setInstallsView({ filter: "enabled" });
		expect(installsView()).toMatchObject({ filter: "enabled", query: "hud" });
		setInstallsView({ filter: "all", query: "" });
	});
});
