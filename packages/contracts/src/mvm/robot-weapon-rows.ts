// How the weapons of TF2 and of the MvM robots are kept in files (#4586):
// written by `bun run game:robot-weapons`, read by the API.
import ids from "../stats/tf2-attribute-ids.json";
import {
	type BookWeapon,
	type CarriedWeapon,
	nameKey,
	ROBOT_CLASSES,
	type RobotClass,
	WEAPON_SLOTS,
	type WeaponBook,
	type WeaponSlot,
} from "./robot-loadout";
import type { MissionRobot } from "./robot-weapons";

/**
 * TF2's weapons by item number: `name in the item list | English name | entity
 * | slot | classes | the weapon it is a look of`. A class is `scout`, or
 * `soldier:secondary` where its slot is another one, and has a `*` when it
 * spawns with the weapon.
 */
export type WeaponRows = Readonly<Record<string, string>>;

export interface NamedWeapon extends BookWeapon {
	/** The weapon this one is only a look of, such as Festive or Botkiller. */
	lookOf?: number;
	/** In English, as TF2 shows it. */
	name: string;
	/** In TF2's item list. */
	schema: string;
}

const CLASS_PART = /^(\w+?)(?::(\w+))?(\*)?$/;

const isClass = (word: string): word is RobotClass =>
	(ROBOT_CLASSES as readonly string[]).includes(word);
const slotOf = (word: string | undefined): WeaponSlot | undefined =>
	WEAPON_SLOTS.find((slot) => slot === word);

export function weaponRow(weapon: Omit<NamedWeapon, "id">): string {
	const classes = ROBOT_CLASSES.flatMap((cls) => {
		const slot = weapon.slots[cls];
		const own = slot === weapon.slot ? "" : `:${slot}`;
		return slot ? [`${cls}${own}${weapon.stock.includes(cls) ? "*" : ""}`] : [];
	});
	return [
		weapon.schema,
		weapon.name,
		weapon.entity,
		weapon.slot,
		classes.join(" "),
		...(weapon.lookOf === undefined ? [] : [weapon.lookOf]),
	].join(" | ");
}

/** Every weapon of the file, by item number. */
export function weaponsOfRows(rows: WeaponRows): Map<number, NamedWeapon> {
	return new Map(
		Object.entries(rows).map(([id, row]) => {
			const [schema = "", name = "", entity = "", place = "", list = "", look] =
				row.split(" | ");
			const slot = slotOf(place) ?? "primary";
			const slots: Partial<Record<RobotClass, WeaponSlot>> = {};
			const stock: RobotClass[] = [];
			for (const part of list.split(" ")) {
				const [, cls = "", own, star] = CLASS_PART.exec(part) ?? [];
				if (isClass(cls)) {
					slots[cls] = slotOf(own) ?? slot;
					if (star) {
						stock.push(cls);
					}
				}
			}
			return [
				Number(id),
				{
					entity,
					id: Number(id),
					...(look ? { lookOf: Number(look) } : {}),
					name,
					schema,
					slot,
					slots,
					stock,
				},
			];
		})
	);
}

export const weaponBook = (weapons: Iterable<NamedWeapon>): WeaponBook =>
	new Map([...weapons].map((weapon) => [nameKey(weapon.schema), weapon]));

const ATTRIBUTE_IDS: Readonly<Record<string, number>> = ids;
const ATTRIBUTE_NAMES = new Map(
	Object.keys(ids).map((name) => [String(ATTRIBUTE_IDS[name]), name])
);
/** Before the item number; none for the weapon a robot fights with. */
const USE_SIGNS = { "+": "beside", "~": "later" } as const;
const SEPARATORS = /[%|;\n]/g;
const TITLE = "*";

/** So that a name with a separator in it stays one name. */
const safe = (text: string) => text.replace(SEPARATORS, encodeURIComponent);
const unsafe = (text: string) =>
	text.includes("%") ? decodeURIComponent(text) : text;

/** 1, 2, 3, 5 as "1-3 5". */
export function waveText(waves: readonly number[]): string {
	const runs: [number, number][] = [];
	for (const wave of waves) {
		const run = runs.at(-1);
		if (run && run[1] === wave - 1) {
			run[1] = wave;
		} else {
			runs.push([wave, wave]);
		}
	}
	return runs.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(" ");
}

function wavesOf(text: string): number[] {
	return text
		.split(" ")
		.filter(Boolean)
		.flatMap((run) => {
			const [from = 0, to = from] = run.split("-").map(Number);
			return Array.from({ length: to - from + 1 }, (_, at) => from + at);
		});
}

function weaponText({ attributes, id, title, use }: CarriedWeapon): string {
	const sign = { beside: "+", later: "~", main: "" }[use];
	return [
		`${sign}${id}`,
		...(title ? [`${TITLE}=${safe(title)}`] : []),
		...attributes.map(
			([name, value]) =>
				`${ATTRIBUTE_IDS[nameKey(name)] ?? safe(name)}=${safe(value)}`
		),
	].join(";");
}

function weaponOf(text: string): CarriedWeapon {
	const [item = "", ...pairs] = text.split(";");
	const sign = item.charAt(0);
	const use = sign === "+" || sign === "~" ? USE_SIGNS[sign] : "main";
	const attributes: CarriedWeapon["attributes"] = [];
	let title = "";
	for (const pair of pairs) {
		const at = pair.indexOf("=");
		const key = pair.slice(0, at);
		const value = unsafe(pair.slice(at + 1));
		if (key === TITLE) {
			title = value;
		} else {
			attributes.push([ATTRIBUTE_NAMES.get(key) ?? unsafe(key), value]);
		}
	}
	return {
		attributes,
		id: Number(use === "main" ? item : item.slice(1)),
		...(title ? { title } : {}),
		use,
	};
}

/**
 * The robots of one mission, one per line: `waves|kind|name|weapon|weapon`,
 * such as `1-3 5|giant soldier|Giant Soldier|18;2=1.5|+129`. A weapon is its
 * item number, `*=` the mission's own name for it, then each attribute's
 * number (or its name, without one) and value. `+` is carried beside the one it
 * fights with, `~` comes later in the wave.
 */
export const robotsText = (robots: readonly MissionRobot[]): string =>
	robots
		.map(({ buster, cls, giant, name, waves, weapons }) =>
			[
				waveText(waves),
				[buster ? "buster" : "", giant ? "giant" : "", cls]
					.filter(Boolean)
					.join(" "),
				safe(name),
				...weapons.map(weaponText),
			].join("|")
		)
		.join("\n");

export const robotsOf = (text: string): MissionRobot[] =>
	text
		.split("\n")
		.filter(Boolean)
		.map((line) => {
			const [waves = "", kind = "", name = "", ...weapons] = line.split("|");
			const words = kind.split(" ");
			return {
				buster: words.includes("buster"),
				cls: words.find(isClass) ?? "scout",
				giant: words.includes("giant"),
				name: unsafe(name),
				waves: wavesOf(waves),
				weapons: weapons.map(weaponOf),
			};
		});
