import { describe, expect, test } from "bun:test";

import { freshPacks } from "./fresh-packs";
import { type CatalogEntry, catalogPacks } from "./mock-catalog";
import { MODS } from "./mods";
import type { PackView } from "./types";

const entry = (key: string, status: PackView["status"]): CatalogEntry => [
	key,
	key,
	"",
	100,
	10,
	status,
];

const keysOf = (entries: CatalogEntry[], change: Partial<PackView> = {}) =>
	freshPacks(catalogPacks(entries).map((pack) => ({ ...pack, ...change }))).map(
		(pack) => pack.key
	);

describe("freshPacks", () => {
	test("a player without packs gets only what the old DLC had", () => {
		expect(
			keysOf([
				entry("core", "not_installed"),
				entry("maps-titan", "not_installed"),
				entry("maps-mvm", "not_installed"),
				entry("mode-vsh", "not_installed"),
			])
		).toEqual(["core", "maps-titan"]);
	});

	test("the packs the player has come down again, current ones too", () => {
		expect(
			keysOf([
				entry("core", "outdated"),
				entry("mode-mvm", "installed"),
				entry("mode-surf", "not_installed"),
			])
		).toEqual(["core", "mode-mvm"]);
	});

	test("none that is turned off, a mod or no longer offered", () => {
		const [mod = ""] = Object.keys(MODS);
		expect(
			keysOf([entry("core", "disabled"), entry(mod, "installed")])
		).toEqual([]);
		expect(keysOf([entry("maps-old", "installed")], { remote: null })).toEqual(
			[]
		);
	});

	test("never the pictures, which are not in TF2", () => {
		expect(
			keysOf([entry("weare-titan", "installed")], { target: "pictures" })
		).toEqual([]);
	});
});
