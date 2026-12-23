// Made-up TF2 item data that passes the check (../data-check.ts), with the
// sizes the real lists have for skins, taunts and unusual effects. Test-only.

import { TF2_CLASSES } from "../../tf2-trading/item-spec";

type Entries = Record<string, unknown>;
/** The files by name, with their lists open to change. */
export type FixtureFiles = Record<string, Record<string, unknown>>;

/** What the job read out of build 11345174 (run 50970931680). */
export const REAL_COUNTS = {
	hatEffects: 366,
	skins: 250,
	tauntEffects: 209,
	taunts: 128,
	weaponEffects: 4,
} as const;

export const CLASS_ITEMS = 1100;
const TRADE_GOODS = 60;
const EFFECTS = 666;
const FIRST_TRADE_GOOD = 50_000;
const FIRST_WEAPON_EFFECT = 701;
const FIRST_TAUNT_EFFECT = 3001;

/** `count` entries with ids from `first` on. */
function entries(
	first: number,
	count: number,
	make: (id: number) => unknown
): Entries {
	return Object.fromEntries(
		Array.from({ length: count }, (_, index) => [
			String(first + index),
			make(first + index),
		])
	);
}

const effect = (id: number) => `Effect ${id}`;

/** A fresh set of all fourteen files; the caller may change it. */
export function tf2DataFixture(): FixtureFiles {
	const files: FixtureFiles = {
		"effects.json": entries(1, EFFECTS, effect),
		"skins.json": {
			legacy: { "15000": { skin: 1, weapon: 200 } },
			skins: entries(1, REAL_COUNTS.skins, (id) => ({
				grade: "elite",
				name: `Skin ${id}`,
				picture: null,
				weapons: [200],
				wears: [1, 2, 3, 4, 5],
			})),
			v: 1,
		},
		"taunts.json": {
			items: entries(30_000, REAL_COUNTS.taunts, (id) => ({
				classes: ["scout"],
				name: `Taunt ${id}`,
				picture: null,
			})),
			v: 1,
		},
		"trade-goods.json": {
			items: entries(FIRST_TRADE_GOOD, TRADE_GOODS, (id) => ({
				icon: null,
				kind: "tool",
				name: `Tool ${id}`,
				tradable: true,
			})),
		},
		"unusuals.json": {
			hat: entries(1, REAL_COUNTS.hatEffects, effect),
			taunt: entries(FIRST_TAUNT_EFFECT, REAL_COUNTS.tauntEffects, effect),
			v: 1,
			weapon: entries(FIRST_WEAPON_EFFECT, REAL_COUNTS.weaponEffects, effect),
		},
	};
	for (const tf2Class of TF2_CLASSES) {
		files[`items-${tf2Class}.json`] = {
			class: tf2Class,
			items: entries(1, CLASS_ITEMS, (id) => ({
				i: `item_${id}`,
				n: `Item ${id}`,
				s: "cosmetic",
			})),
			stock: {},
			v: 1,
		};
	}
	return files;
}

/** One list of the fixture, for changing it. */
export function listOf(
	files: FixtureFiles,
	file: string,
	key: string
): Entries {
	const list = files[file]?.[key];
	if (typeof list !== "object" || list === null) {
		throw new Error(`${file} has no ${key}`);
	}
	return list as Entries;
}

/** Takes the first `count` entries out of a list; answers their ids. */
export function removeFrom(list: Entries, count: number): string[] {
	const ids = Object.keys(list).slice(0, count);
	for (const id of ids) {
		Reflect.deleteProperty(list, id);
	}
	return ids;
}
