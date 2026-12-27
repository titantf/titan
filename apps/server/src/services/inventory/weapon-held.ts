// What a Mythic or Exotic weapon gives the player while it is in their hands
// (#1657), in TF2's words: the robot's own stats, and with an Exotic also its
// health, size and look. The game decides it (include/titan/weapon-powers-rules.inc
// and weapon-body-rules.inc); this is the same list with the same limits, and
// weapon-held.test.ts compares the two. Pure: no database.
import type {
	ItemStat,
	WeaponBody,
	WeaponTier,
} from "@hype/contracts/item-details";
import { itemStats, type StatValue } from "@hype/contracts/stats/item-stats";
import { weaponClassOf } from "@hype/contracts/weapon-loadout";

import { setStats } from "./item-stats";

/** `times`: 1 is normal. `add`: 0 is normal. `on`: the holder has it or not. */
type Counts = "add" | "on" | "times";

/** Attribute id, how it counts, its lowest and highest value; the most important first. */
export const HELD_STATS: readonly (readonly [
	id: number,
	counts: Counts,
	low: number,
	high: number,
])[] = [
	// damage and fire rate
	[2, "times", 0.5, 2],
	[1, "times", 0.5, 1],
	[6, "times", 0.6, 2],
	[5, "times", 1, 2],
	// speed and jump
	[107, "times", 1, 1.3],
	[326, "times", 1, 2],
	[610, "times", 1, 3],
	[275, "on", 0, 1],
	// resistances: together never less than a quarter of the damage, and what makes a robot weaker goes along
	[60, "times", 0.5, 1],
	[62, "times", 0.5, 1],
	[64, "times", 0.5, 1],
	[66, "times", 0.5, 1],
	[205, "times", 0.75, 1.5],
	[206, "times", 0.75, 1.5],
	[412, "times", 0.75, 1.5],
	[61, "times", 1, 1.5],
	[63, "times", 1, 1.5],
	[65, "times", 1, 1.5],
	[67, "times", 1, 1.5],
	[402, "on", 0, 1],
	// health: a slow regeneration, never enough to stand in fire
	[57, "add", 0, 10],
	[129, "add", -3, 0],
	[180, "add", 0, 100],
	[16, "add", 0, 20],
	[220, "add", 0, 50],
	// pushed around less
	[252, "times", 0.4, 1],
	[329, "times", 0.3, 1],
	[405, "times", 0.3, 1],
	// on a hit or a kill
	[31, "add", 0, 5],
	[149, "add", 0, 5],
	[208, "on", 0, 1],
	[218, "on", 0, 1],
	[32, "add", 0, 0.5],
	[182, "add", 0, 3],
	[181, "on", 0, 2],
	// reload, clip, ammo and shots
	[318, "times", 0.4, 1.6],
	[4, "times", 1, 3],
	[3, "times", 0.5, 1],
	[440, "add", 0, 8],
	[112, "add", 0, 0.25],
	[45, "times", 1, 2],
	[323, "add", 0, 2],
	[488, "add", 0, 4],
	[411, "add", 0, 3],
	[99, "times", 1, 1.5],
	[100, "times", 0.5, 1],
	[103, "times", 0.5, 2],
	[71, "times", 1, 2],
	[73, "times", 1, 2],
	[264, "times", 1, 2],
	// healing, banners, captures, switching
	[8, "times", 1, 2],
	[10, "times", 1, 2],
	[314, "add", 0, 4],
	[319, "times", 1, 2],
	[278, "times", 0.4, 1],
	[249, "times", 1, 3],
	[202, "times", 1, 2],
	[137, "times", 1, 2],
	[68, "add", 0, 2],
	[178, "times", 0.4, 1],
	[177, "times", 1, 1.5],
];

/** Most attributes a weapon has with the robot's on it, "provide on active" among them. */
export const HELD_ON_WEAPON = 18;

/** The limits of an Exotic's health and size: against robots, and against players. */
export const HELD_BODY = {
	giant: 1.5,
	healthMax: 10_000,
	healthPvp: 1.5,
	scaleMax: 2,
	scaleMin: 0.75,
	scalePvp: 1.25,
} as const;

/** TF2's own full health of each class (TFClassType). */
const CLASS_HEALTH: Readonly<Record<number, number>> = {
	1: 125,
	2: 125,
	3: 200,
	4: 175,
	5: 150,
	6: 300,
	7: 175,
	8: 125,
	9: 125,
};

/** The parts of a stored weapon this is read from. */
export interface HeldWeapon {
	attrs?: readonly StatValue[] | null;
	classType: number;
	defindex?: number | null;
	robot?: {
		attrs?: readonly StatValue[] | null;
		health: number;
		name?: string | null;
		scale: number;
	} | null;
	tier?: WeaponTier | null;
}

const clamp = (value: number, low: number, high: number) =>
	Math.min(Math.max(value, low), high);

/** `value` is more than nothing within the limits of this stat. */
const gives = (
	[, counts, low, high]: (typeof HELD_STATS)[number],
	value: number | undefined
): value is number =>
	value !== undefined &&
	clamp(value, low, high) !== (counts === "times" ? 1 : 0);

/** A robot with these attributes has a stat to give to who holds its weapon. */
export const givesStats = (attrs: readonly StatValue[]): boolean =>
	HELD_STATS.some((row) =>
		gives(row, attrs.find(({ id }) => id === row[0])?.value)
	);

/** A robot of this class has more health than the class, or a bigger body, within the limits. */
export const givesBody = (
	classType: number,
	{ health, scale }: { health: number; scale: number }
): boolean =>
	Math.min(health, HELD_BODY.healthMax) >
		(CLASS_HEALTH[classType] ?? HELD_BODY.healthMax) ||
	Math.min(scale, HELD_BODY.scaleMax) > 1;

/** What `power` adds to a weapon that has this stat at `own` already, within the limits. */
function added(
	[, counts, low, high]: (typeof HELD_STATS)[number],
	own: number | undefined,
	power: number
): number {
	const within = clamp(power, low, high);
	if (own === undefined) {
		return within;
	}
	if (counts === "on") {
		return own > 0 ? 0 : within;
	}
	const least = Math.min(own, low);
	const most = Math.max(own, high);
	if (counts === "add") {
		return clamp(own + within, least, most) - own;
	}
	return own === 0 ? 1 : clamp(own * within, least, most) / own;
}

/** The robot's stats the holder gets on top of the weapon's own. */
function heldPowers(weapon: HeldWeapon): StatValue[] {
	const robot = new Map(
		(weapon.robot?.attrs ?? []).map((a) => [Number(a.id), Number(a.value)])
	);
	const own = new Map(setStats(weapon).map((a) => [a.id, a.value]));
	const onWeapon = new Set((weapon.attrs ?? []).map((a) => Number(a.id)));
	let used = onWeapon.size + 1;
	const powers: StatValue[] = [];
	for (const row of HELD_STATS) {
		const [id] = row;
		const value = robot.get(id);
		if (!gives(row, value)) {
			continue;
		}
		if (!onWeapon.has(id)) {
			if (used >= HELD_ON_WEAPON) {
				continue;
			}
			used += 1;
		}
		powers.push({ id, value: added(row, own.get(id), value) });
	}
	return powers;
}

const shown = (n: number) =>
	(Math.round(n * 100) / 100).toLocaleString("en-US");

/** A value and the lower one against players, where they differ. */
const withPvp = (value: string, pvp: string) =>
	value === pvp ? value : `${value} (${pvp} against players)`;

/** The robot's body an Exotic gives its holder; null for any other weapon. */
export function weaponBody({ robot, tier }: HeldWeapon): WeaponBody | null {
	return robot && tier === "exotic"
		? {
				giant: robot.scale >= HELD_BODY.giant,
				...(robot.name ? { name: robot.name } : {}),
				scale: clamp(robot.scale, HELD_BODY.scaleMin, HELD_BODY.scaleMax),
			}
		: null;
}

/** An Exotic's health, size and look. */
function heldBody(weapon: HeldWeapon): ItemStat[] {
	const { classType, robot } = weapon;
	const cls = weaponClassOf(classType)?.name;
	const own = CLASS_HEALTH[classType];
	const body = weaponBody(weapon);
	if (!(robot && body && cls && own)) {
		return [];
	}
	const lines: ItemStat[] = [];
	const health = (most: number) =>
		Math.max(own, Math.min(robot.health, Math.floor(most)));
	if (health(HELD_BODY.healthMax) > own) {
		const most = shown(health(HELD_BODY.healthMax));
		const pvp = shown(health(own * HELD_BODY.healthPvp));
		lines.push({ text: `Max health ${withPvp(most, pvp)}`, tone: "good" });
	}
	const size = (most: number) => `${shown(Math.min(body.scale, most))}×`;
	if (size(HELD_BODY.scaleMax) !== "1×") {
		const text = withPvp(size(HELD_BODY.scaleMax), size(HELD_BODY.scalePvp));
		lines.push({ text: `Body size ${text}`, tone: "plain" });
	}
	const kind = body.giant ? "giant robot" : "robot";
	lines.push({ text: `You look like a ${kind} ${cls}`, tone: "plain" });
	return lines;
}

/** Everything the weapon gives its holder; empty for a Base weapon. */
export function heldStats(weapon: HeldWeapon): ItemStat[] {
	if (!weapon.robot || (weapon.tier ?? "base") === "base") {
		return [];
	}
	const lines = [...heldBody(weapon), ...itemStats(heldPowers(weapon))];
	const { name } = weapon.robot;
	if (!name) {
		return lines;
	}
	return [{ text: `Robot: ${name}`, tone: "plain" }, ...lines];
}
