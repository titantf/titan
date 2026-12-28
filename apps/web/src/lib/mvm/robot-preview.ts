// What a robot of the Mission Maker looks like and carries (#1618): its size
// beside a player, its health and the weapons it ends up with, its class's
// stock ones included. Only for showing: nothing here is written to the .pop.

import type { BalanceAttribute } from "@hype/contracts/balance/lists";
import { statLines } from "@hype/contracts/balance/stat-words";
import type { ItemStat } from "@hype/contracts/item-details";
import type { TfClass } from "@hype/contracts/tf2-creations/common";

import { isLook } from "./cosmetics";
import { isKey, type KvNode } from "./keyvalues";
import type { Bot } from "./mission";
import { numberOf } from "./numbers";
import { fullRobot, weaponLimitOf } from "./robot-traits";
import {
	CLASS_IDS,
	classLabel,
	classOf,
	faceOf,
	type RobotFace,
} from "./robots";

type WeaponSlot = "melee" | "primary" | "secondary";

/** What each class has without any setting: health and stock weapons. */
const CLASSES: Readonly<
	Record<
		TfClass,
		{ health: number; stock: readonly (readonly [WeaponSlot, string])[] }
	>
> = {
	demoman: {
		health: 175,
		stock: [
			["primary", "TF_WEAPON_GRENADELAUNCHER"],
			["secondary", "TF_WEAPON_PIPEBOMBLAUNCHER"],
			["melee", "TF_WEAPON_BOTTLE"],
		],
	},
	engineer: {
		health: 125,
		stock: [
			["primary", "TF_WEAPON_SHOTGUN_PRIMARY"],
			["secondary", "TF_WEAPON_PISTOL"],
			["melee", "TF_WEAPON_WRENCH"],
		],
	},
	heavy: {
		health: 300,
		stock: [
			["primary", "TF_WEAPON_MINIGUN"],
			["secondary", "TF_WEAPON_SHOTGUN_HWG"],
			["melee", "TF_WEAPON_FISTS"],
		],
	},
	medic: {
		health: 150,
		stock: [
			["primary", "TF_WEAPON_SYRINGEGUN_MEDIC"],
			["secondary", "TF_WEAPON_MEDIGUN"],
			["melee", "TF_WEAPON_BONESAW"],
		],
	},
	pyro: {
		health: 175,
		stock: [
			["primary", "TF_WEAPON_FLAMETHROWER"],
			["secondary", "TF_WEAPON_SHOTGUN_PYRO"],
			["melee", "TF_WEAPON_FIREAXE"],
		],
	},
	scout: {
		health: 125,
		stock: [
			["primary", "TF_WEAPON_SCATTERGUN"],
			["secondary", "TF_WEAPON_PISTOL_SCOUT"],
			["melee", "TF_WEAPON_BAT"],
		],
	},
	sniper: {
		health: 125,
		stock: [
			["primary", "TF_WEAPON_SNIPERRIFLE"],
			["secondary", "TF_WEAPON_SMG"],
			["melee", "TF_WEAPON_CLUB"],
		],
	},
	soldier: {
		health: 200,
		stock: [
			["primary", "TF_WEAPON_ROCKETLAUNCHER"],
			["secondary", "TF_WEAPON_SHOTGUN_SOLDIER"],
			["melee", "TF_WEAPON_SHOVEL"],
		],
	},
	spy: {
		health: 125,
		stock: [
			["secondary", "TF_WEAPON_REVOLVER"],
			["melee", "TF_WEAPON_KNIFE"],
		],
	},
};

/** The size TF2 gives a giant without a size of its own. */
const GIANT_SIZE = 1.75;

export interface RobotPreview {
	cls: TfClass | null;
	face: RobotFace;
	/** With everything the mission's own template sets on it. */
	full: Bot;
	/** Null when only its template's file knows. */
	health: number | null;
	/** "Giant Heavy", whatever the robot is called. */
	kind: string;
	/** Its template is in a file outside the mission, which sets more. */
	outside: boolean;
	/** Times the size of a player. */
	size: number;
}

export function previewOf(
	bot: Bot,
	templates: readonly KvNode[] = []
): RobotPreview {
	const full = fullRobot(bot, templates);
	const own = faceOf(bot, templates);
	const giant = own.giant || faceOf(full).giant;
	const botClass = classOf(bot, templates) ?? classOf(full, templates);
	const cls = botClass ? CLASS_IDS[botClass] : null;
	const template = full.template.trim();
	const outside =
		template !== "" && !templates.some((node) => isKey(node, template));
	const scale = numberOf(full.scale) ?? 0;
	const usual = giant ? GIANT_SIZE : 1;
	const classHealth = cls && !outside ? CLASSES[cls].health : null;
	return {
		cls,
		face: { ...own, giant },
		full,
		health: numberOf(full.health) ?? classHealth,
		kind: `${giant ? "Giant " : ""}${botClass ? classLabel(botClass) : "Robot"}`,
		outside,
		size: scale > 0 ? scale : usual,
	};
}

/** What attribute rows do, in TF2's words; a row still being typed is not one yet. */
export const rowStats = (rows: readonly BalanceAttribute[]): ItemStat[] =>
	statLines(rows.filter(({ value }) => value.trim() !== ""));

export interface Carried {
	hat: boolean;
	name: string;
	/** What the mission changes on it, in TF2's words. Its paint, effect and
	 * style are left out: they are to be seen on the robot. */
	stats: ItemStat[];
	/** False for a weapon its weapon limit keeps it from using. */
	used: boolean;
}

const nameKey = (name: string) => name.trim().toLowerCase();

/** The one slot a weapon limit leaves; one for buildings leaves none. */
const LIMIT_SLOTS: Readonly<Record<string, WeaponSlot | "none">> = {
	buildingonly: "none",
	meleeonly: "melee",
	pdaonly: "none",
	primaryonly: "primary",
	secondaryonly: "secondary",
};

/** The slot its weapon limit keeps it to; undefined when it can choose. */
export function weaponSlotOf(bot: Bot): WeaponSlot | undefined {
	const slot = LIMIT_SLOTS[weaponLimitOf(bot)];
	return slot === "none" ? undefined : slot;
}

/**
 * Its weapons, then its hats: what it is given, and its class's stock weapon
 * in each slot nothing was picked for.
 */
export function carriedBy(
	{ cls, full, outside }: Pick<RobotPreview, "cls" | "full" | "outside">,
	/** An item's slot, "cosmetic" for a hat, null for one nobody knows. */
	slotOf: (name: string) => string | null
): Carried[] {
	const names = new Map(
		full.items
			.filter((name) => name.trim())
			.map((name) => [nameKey(name), name.trim()])
	);
	const given = [...names.values()].map((name) => ({
		name,
		slot: slotOf(name),
	}));
	const taken = new Set(given.map(({ slot }) => slot));
	const stock = cls && !outside ? CLASSES[cls].stock : [];
	const all = [
		...stock
			.filter(([slot, name]) => !(taken.has(slot) || names.has(nameKey(name))))
			.map(([slot, name]) => ({ name, slot })),
		...given,
	];
	const limit = LIMIT_SLOTS[weaponLimitOf(full)];
	const carried = all.map(({ name, slot }) => {
		const hat = slot === "cosmetic";
		return {
			hat,
			name,
			stats: rowStats(
				full.itemAttributes
					.filter((entry) => nameKey(entry.item) === nameKey(name))
					.flatMap((entry) => entry.attributes)
					.filter((row) => !isLook(row))
			),
			used: !limit || hat || slot === null || slot === limit,
		};
	});
	return [
		...carried.filter(({ hat }) => !hat),
		...carried.filter(({ hat }) => hat),
	];
}
