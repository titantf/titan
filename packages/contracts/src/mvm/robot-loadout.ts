// What a robot of a mission holds (#4586): its class's stock weapons, what the
// mission gives it in their place, and which of them it fights with. The rules
// are the game's own; the mission around it: ./robot-weapons.
import { attributeInfo } from "./catalog/attributes";
import { childText, isKey, type KvNode } from "./keyvalues";

export const ROBOT_CLASSES = [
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
export type RobotClass = (typeof ROBOT_CLASSES)[number];

/** Rafmod's slot numbers are the places in this list. */
export const WEAPON_SLOTS = [
	"primary",
	"secondary",
	"melee",
	"building",
	"pda",
	"pda2",
] as const;
export type WeaponSlot = (typeof WEAPON_SLOTS)[number];

/** One weapon of TF2's item list. */
export interface BookWeapon {
	/** The entity, such as `tf_weapon_bat`. */
	entity: string;
	id: number;
	/** Where it goes on a class that has no place of its own for it. */
	slot: WeaponSlot;
	/** The classes that carry it, and the slot it has on each. */
	slots: Partial<Record<RobotClass, WeaponSlot>>;
	/** Classes that spawn with it. */
	stock: readonly RobotClass[];
}

/** TF2's weapons by their name in its item list, lower case. */
export type WeaponBook = ReadonlyMap<string, BookWeapon>;

export interface CarriedWeapon {
	/** What the mission sets on it, as the attribute's name and value. */
	attributes: [name: string, value: string][];
	id: number;
	/** The mission's own name for it. */
	title?: string;
	/**
	 * "main" is what it fights with, and so what it can drop. "later" comes
	 * only after something happened in the wave, such as a gate that fell.
	 */
	use: "beside" | "later" | "main";
}

/** A weapon of the mission's own (`CustomWeapon`, Rafmod): a TF2 one, changed. */
export interface OwnWeapon {
	attributes: [string, string][];
	item: string;
	title: string;
}

interface Held {
	attributes: CarriedWeapon["attributes"];
	/** By the mission, and not its class's stock weapon. */
	given: boolean;
	title?: string;
	weapon: BookWeapon;
}

type Loadout = Map<WeaponSlot, Held>;

/** The start of each `Class` word, as the game compares it. */
const CLASS_STARTS: readonly (readonly [string, RobotClass])[] = [
	["demo", "demoman"],
	["engineer", "engineer"],
	["heavy", "heavy"],
	["medic", "medic"],
	["pyro", "pyro"],
	["scout", "scout"],
	["sniper", "sniper"],
	["soldier", "soldier"],
	["spy", "spy"],
];
/** The slot a weapon limit leaves; null for one without a weapon. */
const LIMITS: Readonly<Record<string, WeaponSlot | null>> = {
	buildingonly: null,
	meleeonly: "melee",
	pdaonly: null,
	primaryonly: "primary",
	secondaryonly: "secondary",
};
/** What a class fights with when nothing limits it, first to last. */
const FIGHTS_WITH: Readonly<Partial<Record<RobotClass, WeaponSlot[]>>> = {
	medic: ["secondary", "primary", "melee"],
	spy: ["melee", "secondary", "primary"],
};
const USUAL: readonly WeaponSlot[] = ["primary", "secondary", "melee"];
/** Families of attributes that say nothing of how a weapon fights. */
const NOT_STATS: ReadonlySet<string> = new Set([
	"ai",
	"item",
	"logic",
	"look",
	"sound",
	"spell",
]);
const TITLE = "item name text override";
const HOLDABLE = /^(?:saxxy$|tf_weapon_(?!builder$|sapper$|invis$|pda))/;

/**
 * A weapon that is held and used, not worn: only these can be dropped
 * (`RobotWeapon_IsHoldable` of the titan-robotweapons plugin).
 */
export const isHoldable = (entity: string): boolean => HOLDABLE.test(entity);

/** Names are compared in any case. */
export const nameKey = (name: string) => name.trim().toLowerCase();

export const kids = (node: KvNode | undefined): KvNode[] =>
	node && Array.isArray(node.value) ? node.value : [];

export const allOf = (nodes: readonly KvNode[], key: string) =>
	nodes.filter((node) => isKey(node, key));

const textOf = (node: KvNode | undefined): string =>
	typeof node?.value === "string" ? node.value.trim() : "";

/** The game goes with the last one it reads. */
export const lastText = (nodes: readonly KvNode[], key: string): string =>
	textOf(nodes.findLast((node) => isKey(node, key)));

/** The class a `Class` line means; null for one the game does not know. */
export function robotClass(written: string): RobotClass | null {
	const word = nameKey(written);
	return CLASS_STARTS.find(([start]) => word.startsWith(start))?.[1] ?? null;
}

const pairsOf = (nodes: readonly KvNode[], not: readonly string[]) =>
	nodes
		.filter(
			(node) =>
				typeof node.value === "string" && !not.some((key) => isKey(node, key))
		)
		.map((node): [string, string] => [node.key.trim(), textOf(node)]);

/** The weapons a mission made itself, by their names. */
export function ownWeapons(nodes: readonly KvNode[]): Map<string, OwnWeapon> {
	const found = new Map<string, OwnWeapon>();
	for (const block of allOf(nodes, "customweapon")) {
		const inner = kids(block);
		const isOne = allOf(inner, "originalitemname").length > 0;
		const weapons = isOne
			? [block]
			: inner.filter(({ value }) => Array.isArray(value));
		for (const weapon of weapons) {
			const parts = kids(weapon);
			const title = childText(parts, "name").trim() || weapon.key;
			found.set(nameKey(title), {
				attributes: pairsOf(parts, ["name", "originalitemname"]),
				item: childText(parts, "originalitemname").trim(),
				title,
			});
		}
	}
	return found;
}

/** Only what changes how the weapon fights; the last value of each counts. */
function statsOf(pairs: readonly [string, string][]): [string, string][] {
	const stats = new Map<string, [string, string]>();
	for (const [name, value] of pairs) {
		const info = attributeInfo(name);
		if (info && !NOT_STATS.has(info.group) && value !== "") {
			stats.set(info.name, [info.name, value]);
		}
	}
	return [...stats.values()].sort(([a], [b]) => (a < b ? -1 : 1));
}

/** What `ItemAttributes` set, by the item they name. */
function changesOf(body: readonly KvNode[]) {
	const changes = new Map<string, [string, string][]>();
	for (const block of allOf(body, "itemattributes")) {
		const item = nameKey(childText(kids(block), "itemname"));
		changes.set(item, [
			...(changes.get(item) ?? []),
			...pairsOf(kids(block), ["itemname"]),
		]);
	}
	return changes;
}

function loadoutOf(
	body: readonly KvNode[],
	cls: RobotClass,
	book: WeaponBook,
	/** An item of the mission; null for one that is no weapon. */
	itemOf: (name: string) => { own?: OwnWeapon; weapon: BookWeapon } | null
): Loadout {
	const changes = changesOf(body);
	const loadout: Loadout = new Map();
	const put = (name: string, weapon: BookWeapon, own?: OwnWeapon) => {
		const pairs = [
			...(own?.attributes ?? []),
			...(changes.get(nameKey(name)) ?? []),
		];
		const title =
			pairs.findLast(([key]) => nameKey(key) === TITLE)?.[1] ?? own?.title;
		loadout.set(weapon.slots[cls] ?? weapon.slot, {
			attributes: statsOf(pairs),
			given: !weapon.stock.includes(cls),
			...(title ? { title } : {}),
			weapon,
		});
	};
	for (const [name, weapon] of book) {
		if (weapon.stock.includes(cls)) {
			put(name, weapon);
		}
	}
	for (const node of allOf(body, "item")) {
		const found = itemOf(textOf(node));
		if (found) {
			put(textOf(node), found.weapon, found.own);
		}
	}
	for (const node of allOf(body, "stripitemslot")) {
		const slot = nameKey(textOf(node));
		loadout.delete(WEAPON_SLOTS[Number(slot)] ?? (slot as WeaponSlot));
	}
	return loadout;
}

/** The slot it fights with; null when it has nothing to fight with. */
function mainSlot(
	loadout: Loadout,
	cls: RobotClass,
	body: readonly KvNode[]
): WeaponSlot | null {
	const limit = LIMITS[nameKey(lastText(body, "weaponrestrictions"))];
	if (limit === null) {
		return null;
	}
	const usual = FIGHTS_WITH[cls] ?? USUAL;
	return (
		[...(limit ? [limit] : []), ...usual].find((slot) =>
			isHoldable(loadout.get(slot)?.weapon.entity ?? "")
		) ?? null
	);
}

/**
 * What a robot carries: the weapon it fights with, the ones it was given and
 * the ones the mission changed. The rest of its class's stock weapons, which it
 * hardly ever takes out, are left out.
 */
export function carriedWeapons(
	body: readonly KvNode[],
	cls: RobotClass,
	book: WeaponBook,
	itemOf: (name: string) => { own?: OwnWeapon; weapon: BookWeapon } | null
): CarriedWeapon[] {
	const loadout = loadoutOf(body, cls, book, itemOf);
	const main = mainSlot(loadout, cls, body);
	return [...loadout]
		.filter(
			([slot, { attributes, given }]) =>
				slot === main || given || attributes.length > 0
		)
		.map(([slot, { attributes, title, weapon }]) => ({
			attributes,
			id: weapon.id,
			...(title ? { title } : {}),
			use: slot === main ? "main" : "beside",
		}));
}
