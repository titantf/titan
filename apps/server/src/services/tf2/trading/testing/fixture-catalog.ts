// TEST ONLY: a small cut of the TF2 asset pipeline's catalog files, with the
// game's real definition indexes, names and icons, in the shape tools/tf-assets
// writes them. Suites build the board's catalog from it, so they run without
// the asset folder (which is not in git).

import type { Tf2Class } from "@hype/contracts/tf2-trading/item-spec";
import type { Catalog } from "../catalog/catalog";
import { buildCatalog } from "../catalog/catalog";
import type { CatalogFiles } from "../catalog/catalog-files";
import {
	CATALOG_FILES,
	classFileName,
	EFFECTS_FILE,
	TRADE_GOODS_FILE,
} from "../catalog/catalog-files";

const SCATTERGUN = {
	i: "backpack/weapons/c_models/c_scattergun",
	n: "Scattergun",
	s: "primary",
};
const ROCKET_LAUNCHER = {
	i: "backpack/weapons/w_models/w_rocketlauncher",
	n: "Rocket Launcher",
	s: "primary",
};
const TEAM_CAPTAIN = {
	i: "backpack/player/items/soldier/soldier_officer",
	n: "The Team Captain",
	s: "cosmetic",
};
const BILLS_HAT = {
	i: "backpack/player/items/demo/demo_bill",
	n: "Bill's Hat",
	s: "cosmetic",
};

/** Definition indexes of the fixture's items. */
export const DEFINDEX = {
	billsHat: 126,
	key: 5021,
	nameTag: 5020,
	reclaimed: 5001,
	refined: 5002,
	rocketLauncher: 205,
	scattergun: 200,
	scrap: 5000,
	/** A trade good the game marks untradable; never in the catalog. */
	somethingSpecial: 699,
	teamCaptain: 378,
} as const;

/** Unusual effect ids of the fixture. */
export const EFFECT = { burningFlames: 13, scorchingFlames: 14 } as const;

const CLASS_ITEMS: Partial<Record<Tf2Class, Record<string, unknown>>> = {
	heavy: { 126: BILLS_HAT, 378: TEAM_CAPTAIN },
	medic: { 126: BILLS_HAT, 378: TEAM_CAPTAIN },
	scout: { 126: BILLS_HAT, 200: SCATTERGUN },
	soldier: { 126: BILLS_HAT, 205: ROCKET_LAUNCHER, 378: TEAM_CAPTAIN },
};

const good = (kind: string, name: string, icon: string, tradable = true) => ({
	icon,
	kind,
	name,
	tradable,
});

const TRADE_GOODS = {
	699: good(
		"tool",
		"Something Special For Someone Special",
		"backpack/player/items/all_class/something_special",
		false
	),
	5000: good("metal", "Scrap Metal", "backpack/crafting/pile_of_junk"),
	5001: good("metal", "Reclaimed Metal", "backpack/crafting/pile_of_junk2"),
	5002: good("metal", "Refined Metal", "backpack/crafting/pile_of_junk3"),
	5020: good("tool", "Name Tag", "backpack/crafting/tag"),
	5021: good(
		"key",
		"Mann Co. Supply Crate Key",
		"backpack/player/items/crafting/key"
	),
};

const EFFECTS = {
	0: "Invalid Particle",
	13: "Burning Flames",
	14: "Scorching Flames",
};

/** The fixture's files by name, every class file present. */
export function fixtureCatalogFiles(): CatalogFiles {
	const files = new Map<string, unknown>(
		CATALOG_FILES.map((name) => [name, { items: {} }])
	);
	for (const [tf2Class, items] of Object.entries(CLASS_ITEMS)) {
		files.set(classFileName(tf2Class as Tf2Class), { items });
	}
	files.set(TRADE_GOODS_FILE, { items: TRADE_GOODS });
	files.set(EFFECTS_FILE, EFFECTS);
	return files;
}

export const fixtureCatalog = (): Catalog =>
	buildCatalog(fixtureCatalogFiles());
