// The TF2 picture of every weapon in the balance lists and in the Weapondex
// (#4586), and the classes and slots the lists' weapons are for (#1785), from
// the item data that titan.tf serves and keeps up to date.
//
// `bun run balance:pictures` writes weapon-pictures.json and
// weapon-classes.json in apps/web/src/lib/balance. Run it when a list gets a
// new weapon: the tests beside those files fail until the weapon is in both.
// `bun run fix` then puts the lists in shape.
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import dex from "../../apps/server/src/services/weapondex/tf2-weapons.json";
import { balanceBase } from "../../packages/contracts/src/balance/base";
import {
	BALANCE_LIST_IDS,
	isTextList,
} from "../../packages/contracts/src/balance/lists";
import { weaponsOfRows } from "../../packages/contracts/src/mvm/robot-weapon-rows";

const DATA = "https://titan.tf/api/tf2-data/files";
const OUT = join(import.meta.dir, "../../apps/web/src/lib/balance");
const CLASSES = [
	"scout",
	"soldier",
	"pyro",
	"demoman",
	"heavy",
	"engineer",
	"medic",
	"sniper",
	"spy",
] as const;

/** The item that stands for a weapon class: its stock or first weapon. */
const CLASS_ITEMS: Readonly<Record<string, number>> = {
	saxxy: 264,
	tf_weapon_bat: 0,
	tf_weapon_bonesaw: 8,
	tf_weapon_bottle: 1,
	tf_weapon_buff_item: 129,
	tf_weapon_builder: 736,
	tf_weapon_club: 3,
	tf_weapon_compound_bow: 56,
	tf_weapon_fireaxe: 2,
	tf_weapon_fists: 5,
	tf_weapon_flamethrower: 21,
	tf_weapon_flaregun: 39,
	tf_weapon_grenadelauncher: 19,
	tf_weapon_invis: 30,
	tf_weapon_jar: 58,
	tf_weapon_jar_milk: 222,
	tf_weapon_knife: 4,
	tf_weapon_lunchbox: 42,
	tf_weapon_lunchbox_drink: 46,
	tf_weapon_medigun: 29,
	tf_weapon_minigun: 15,
	tf_weapon_pda_engineer_build: 25,
	tf_weapon_pipebomblauncher: 20,
	tf_weapon_pistol: 23,
	tf_weapon_revolver: 24,
	tf_weapon_rocketlauncher: 18,
	tf_weapon_sapper: 735,
	tf_weapon_scattergun: 13,
	tf_weapon_shotgun: 9,
	tf_weapon_shovel: 6,
	tf_weapon_smg: 16,
	tf_weapon_sniperrifle: 14,
	tf_weapon_sword: 132,
	tf_weapon_syringegun_medic: 17,
	tf_weapon_wrench: 7,
};

/** More items of a weapon class, for the classes the first one is not for. */
const MORE_ITEMS: Readonly<Record<string, readonly number[]>> = {
	saxxy: [423],
	tf_weapon_pistol: [22],
	tf_weapon_shotgun: [10, 11, 12],
};

/** The Grappling Hook, which the item data does not have: any class. */
const ANY_CLASS = new Set(["1152"]);
const SLOTS = new Set(["melee", "primary", "secondary"]);

interface ItemFile {
	/** By item id; `i` is the backpack picture, `s` the slot. */
	items: Record<string, { i: string; s: string }>;
}

async function itemFiles(): Promise<(ItemFile & { name: string })[]> {
	return await Promise.all(
		CLASSES.map(async (name) => {
			const answer = await fetch(`${DATA}/items-${name}.json`);
			if (!answer.ok) {
				throw new Error(`items-${name}.json: ${answer.status}`);
			}
			const { items } = (await answer.json()) as ItemFile;
			return { items, name };
		})
	);
}

const write = (file: string, data: Record<string, unknown>) =>
	writeFileSync(join(OUT, file), `${JSON.stringify(data, null, 2)}\n`);

if (import.meta.main) {
	const files = await itemFiles();
	const weapons = BALANCE_LIST_IDS.filter((list) => !isTextList(list)).flatMap(
		(list) => balanceBase(list)
	);
	const pictures: Record<string, string> = {};
	const classes: Record<string, string[]> = {};
	for (const id of [...new Set(weapons.map((weapon) => weapon.id))].sort()) {
		const first = String(CLASS_ITEMS[id] ?? id);
		const picture = files.find(({ items }) => items[first])?.items[first]?.i;
		if (picture) {
			pictures[id] = picture;
		} else {
			console.warn(`No picture of ${id}`);
		}
		const keys = [
			first,
			...(MORE_ITEMS[id] ?? []).map(String),
			...weapons.flatMap((weapon) => (weapon.id === id ? weapon.keys : [])),
		];
		const fits = files.flatMap(({ items, name }) =>
			ANY_CLASS.has(id)
				? [`${name} other`]
				: keys.flatMap((key) => {
						const slot = items[key]?.s;
						return slot ? [`${name} ${SLOTS.has(slot) ? slot : "other"}`] : [];
					})
		);
		classes[id] = [...new Set(fits)];
	}
	for (const { id, lookOf } of weaponsOfRows(dex.weapons).values()) {
		const picture = files.find(({ items }) => items[id])?.items[id]?.i;
		if (picture && lookOf === undefined) {
			pictures[id] ??= picture;
		}
	}
	write("weapon-pictures.json", pictures);
	write("weapon-classes.json", classes);
}
