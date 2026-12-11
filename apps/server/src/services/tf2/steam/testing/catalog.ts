// TEST ONLY: a small TF2 item data set in the shape of the asset pipeline's
// files (items-<class>.json, effects.json), read by the server's own item
// data reader from memory (unit tests) or from a folder (suites that run the
// whole app with TF2_CATALOG_DIR). Real item names and definition indexes;
// only a few items per class. Never imported by the app.

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TfClass } from "@hype/contracts/tf2-creations/common";
import { TF_CLASSES } from "@hype/contracts/tf2-creations/common";
import type { LoadoutSlot } from "@hype/contracts/tf2-creations/loadout-item";
import type { ClassItems } from "../../catalog/class-items";
import { createClassItems } from "../../catalog/class-items";
import type { Tf2JsonSource } from "../../catalog/json-source";
import { Tf2CatalogUnavailable } from "../../catalog/json-source";

/** Definition indexes the fixtures use. */
export const DEFINDEX = {
	bat: 0,
	billsHat: 126,
	rocketLauncher: 18,
	scattergun: 13,
	shotgun: 10,
	shovel: 6,
	/** Worn by Soldier and Demoman. */
	teamCaptain: 378,
	/** Not in the item data: Steam may list it, the answer leaves it out. */
	unknownHat: 99_999,
} as const;

export const EFFECT = { burningFlames: 13, sunbeams: 17 } as const;

interface FileItem {
	i?: string;
	n: string;
	s: LoadoutSlot;
}

const item = (n: string, s: LoadoutSlot, i?: string): FileItem =>
	i ? { i, n, s } : { n, s };

const teamCaptain = item(
	"The Team Captain",
	"cosmetic",
	"backpack/player/items/all_class/team_captain"
);

/** Each class's items-<class>.json "items", by definition index. */
export const CLASS_FILES: Readonly<Record<TfClass, Record<number, FileItem>>> =
	{
		demoman: { [DEFINDEX.teamCaptain]: teamCaptain },
		engineer: {},
		heavy: {},
		medic: {},
		pyro: {},
		scout: {
			[DEFINDEX.bat]: item("Bat", "melee", "backpack/weapons/c_models/c_bat"),
			[DEFINDEX.billsHat]: item("Bill's Hat", "cosmetic"),
			[DEFINDEX.scattergun]: item(
				"Scattergun",
				"primary",
				"backpack/weapons/c_models/c_scattergun"
			),
		},
		sniper: {},
		soldier: {
			[DEFINDEX.rocketLauncher]: item(
				"Rocket Launcher",
				"primary",
				"backpack/weapons/w_models/w_rocketlauncher"
			),
			[DEFINDEX.shotgun]: item("Shotgun", "secondary"),
			[DEFINDEX.shovel]: item("Shovel", "melee"),
			[DEFINDEX.teamCaptain]: teamCaptain,
		},
		spy: {},
	};

/** effects.json: id to name, with TF2's "no particle" entry. */
export const EFFECTS_FILE: Readonly<Record<number, string>> = {
	0: "Invalid Particle",
	[EFFECT.burningFlames]: "Burning Flames",
	[EFFECT.sunbeams]: "Sunbeams",
};

/** Every file of the fixture by name, as parsed JSON. */
const FILES: ReadonlyMap<string, unknown> = new Map<string, unknown>([
	...TF_CLASSES.map((tfClass): [string, unknown] => [
		`items-${tfClass}.json`,
		{ class: tfClass, items: CLASS_FILES[tfClass] },
	]),
	["effects.json", EFFECTS_FILE],
]);

/** The fixture as the server's item data reader sees it, from memory. */
export function fixtureClassItems(): ClassItems {
	const source: Tf2JsonSource = {
		configured: true,
		load: (name) => {
			const file = FILES.get(name);
			return file === undefined
				? Promise.reject(new Tf2CatalogUnavailable(`${name} is missing`))
				: Promise.resolve(file);
		},
	};
	return createClassItems(source);
}

/** Writes the fixture as the asset pipeline's files into a new temp folder; returns it. */
export function writeFixtureCatalog(): string {
	const dir = mkdtempSync(join(tmpdir(), "hype-tf2-steam-catalog-"));
	for (const [name, file] of FILES) {
		writeFileSync(join(dir, name), JSON.stringify(file));
	}
	return dir;
}
