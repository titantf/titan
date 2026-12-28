// TF2's weapons, read from the game's own item list for the Weapondex (#4586):
// what each is, who carries it, and which are only a look of another one
// (Festive, Botkiller, war paints). Used by ./gen-robot-weapons.
import type {
	RobotClass,
	WeaponSlot,
} from "../../packages/contracts/src/mvm/robot-loadout";
import {
	ROBOT_CLASSES,
	WEAPON_SLOTS,
} from "../../packages/contracts/src/mvm/robot-loadout";
import type { NamedWeapon } from "../../packages/contracts/src/mvm/robot-weapon-rows";
import { englishTokens, resolvePrefabs } from "./gen-taunts";
import { buildBaseStats } from "./gen-weapon-base-stats";
import type { KeyValues } from "./keyvalues";
import { kvBlock, kvString } from "./keyvalues";

export interface Tf2Items {
	/** Every other item: hats, tools, taunts. */
	others: string[];
	weapons: NamedWeapon[];
}

interface SchemaWeapon extends NamedWeapon {
	/** The prefabs that make it this weapon, such as `weapon_bat`. */
	prefabs: ReadonlySet<string>;
	/** The stats it shows. */
	stats: string;
	/** The name in TF2's language files: two items with one are one weapon. */
	token: string;
}

const DIGITS = /^\d+$/u;
/** The rest of the item list has tokens and tools in weapon slots. */
const WEAPON_ENTITY = /^(?:saxxy$|tf_weapon|tf_wearable)/u;
const ARTICLE = /^the\s+/iu;
/** Prefabs that only say what kind of thing it is. */
const LOOSE_PREFAB = /^weapon_(?:case|melee_allclass|base)/u;

const isSlot = (word: string | undefined): word is WeaponSlot =>
	(WEAPON_SLOTS as readonly (string | undefined)[]).includes(word);
/** With a space on each side, so that only whole words are found in it. */
const plainName = (name: string) =>
	` ${name.replace(ARTICLE, "").toLowerCase()} `;

/** Every prefab behind an item, those of its prefabs too. */
function prefabNames(item: KeyValues, prefabs: KeyValues): string[] {
	const names = (from: KeyValues): string[] =>
		(kvString(from, "prefab") ?? "")
			.split(" ")
			.filter(Boolean)
			.flatMap((name) => [name, ...names(kvBlock(prefabs, name))]);
	return names(item);
}

function classesOf(item: KeyValues, slot: WeaponSlot): NamedWeapon["slots"] {
	const slots: NamedWeapon["slots"] = {};
	for (const [name, on] of Object.entries(kvBlock(item, "used_by_classes"))) {
		const cls = ROBOT_CLASSES.find((entry) => entry === name.toLowerCase());
		const own = typeof on === "string" ? on.toLowerCase() : "";
		if (cls && own !== "0") {
			slots[cls] = isSlot(own) ? own : slot;
		}
	}
	return slots;
}

/**
 * Who spawns with what. Two plain weapons can fit one class: the game goes with
 * the one made for it, such as TF_WEAPON_PISTOL_SCOUT.
 */
function setStock(
	weapons: readonly SchemaWeapon[],
	plain: ReadonlySet<number>
) {
	const inSlot = new Map<string, SchemaWeapon[]>();
	for (const weapon of weapons.filter(({ id }) => plain.has(id))) {
		for (const [cls, slot] of Object.entries(weapon.slots)) {
			const key = `${cls} ${slot}`;
			inSlot.set(key, [...(inSlot.get(key) ?? []), weapon]);
		}
	}
	const ends: Partial<Record<RobotClass, string>> = { heavy: "_hwg" };
	for (const [key, fits] of inSlot) {
		const cls = ROBOT_CLASSES.find((entry) => key.startsWith(entry));
		if (cls) {
			const end = ends[cls] ?? `_${cls}`;
			const own = fits.find(({ schema }) => schema.toLowerCase().endsWith(end));
			const chosen = own ?? fits[0];
			if (chosen) {
				chosen.stock = [...chosen.stock, cls];
			}
		}
	}
}

/** The same weapon under another skin: one name, or a longer one with its stats. */
function isLookOf(look: SchemaWeapon, weapon: SchemaWeapon): boolean {
	if (look.token !== "" && look.token === weapon.token) {
		return true;
	}
	return (
		look.stats === weapon.stats &&
		(look.entity === weapon.entity ||
			[...look.prefabs].some((name) => weapon.prefabs.has(name))) &&
		plainName(look.name).includes(plainName(weapon.name))
	);
}

/** Every weapon, with the pool's own standing for their looks. */
function setLooks(weapons: SchemaWeapon[], pool: ReadonlySet<number>) {
	const own: SchemaWeapon[] = [];
	const poolFirst = weapons.toSorted(
		(a, b) => Number(pool.has(b.id)) - Number(pool.has(a.id)) || a.id - b.id
	);
	for (const weapon of poolFirst) {
		const of = pool.has(weapon.id)
			? undefined
			: own.find((other) => isLookOf(weapon, other));
		if (of) {
			weapon.lookOf = of.id;
		} else {
			own.push(weapon);
		}
	}
}

/** `pool`: the weapons players find, which stand for their looks. */
export function readTf2Items(
	itemsGame: KeyValues,
	english: KeyValues,
	pool: ReadonlySet<number>
): Tf2Items {
	const schema = kvBlock(itemsGame, "items_game");
	const prefabs = kvBlock(schema, "prefabs");
	const words = englishTokens(english);
	const stats = buildBaseStats(itemsGame);
	const others: string[] = [];
	const plain = new Set<number>();
	const weapons: SchemaWeapon[] = [];
	for (const [id, raw] of Object.entries(kvBlock(schema, "items"))) {
		if (typeof raw !== "object" || !DIGITS.test(id)) {
			continue;
		}
		const item = resolvePrefabs(raw, prefabs);
		const name = kvString(item, "name") ?? "";
		const slot = kvString(item, "item_slot")?.toLowerCase();
		const entity = (kvString(item, "item_class") ?? "").toLowerCase();
		if (!(isSlot(slot) && WEAPON_ENTITY.test(entity))) {
			others.push(name);
			continue;
		}
		if (kvString(item, "baseitem") === "1") {
			plain.add(Number(id));
		}
		const token = (kvString(item, "item_name") ?? "").toLowerCase();
		weapons.push({
			entity,
			id: Number(id),
			name: words.get(token.replace("#", "")) ?? name,
			prefabs: new Set(
				prefabNames(raw, prefabs).filter(
					(prefab) => prefab.startsWith("weapon_") && !LOOSE_PREFAB.test(prefab)
				)
			),
			schema: name,
			slot,
			slots: classesOf(item, slot),
			stats: stats[id] ?? "",
			stock: [],
			token,
		});
	}
	setStock(weapons, plain);
	setLooks(weapons, pool);
	return {
		others,
		weapons: weapons.map(
			({ prefabs: _prefabs, stats: _stats, token: _token, ...weapon }) => weapon
		),
	};
}
