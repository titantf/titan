// Rolls one weapon with random stats (#1838): which weapon, its tier, its
// stats, its name and its robot (#2929). The only place that does: a find in game and a chest on
// the website both come here, and the result is saved once with the copy.
// Pure: no database, and the random numbers can be passed in.
import type {
	RandomWeaponSettings,
	RandomWeaponTier,
	RandomWeaponTierShares,
} from "@hype/contracts/random-weapons";
import { randomInt } from "@hype/db/lib/fair";
import type { KeptWeapon, KeptWeaponRoll } from "@hype/game-contract";

import { weaponRarity } from "../weapon-rarity";
import { type PoolWeapon, WEAPON_POOL } from "./pool";
import { drawRobot, robotsFor } from "./robots";
import { type RollStat, statsFor } from "./stats";

/** A random whole number from `min` up to, not including, `max`. */
export type Draw = (min: number, max: number) => number;

/** Where a random weapon came from. */
export type RandomWeaponSource = "chest" | "find";

/** Chances are drawn in parts of this, so 0.5% is exact. */
export const CHANCE_PARTS = 1_000_000;

/** True in `percent` of 100 cases. */
export const chance = (percent: number, draw: Draw = randomInt): boolean =>
	draw(0, CHANCE_PARTS) < Math.round((percent * CHANCE_PARTS) / 100);

function oneOf<T>(list: readonly T[], draw: Draw): T {
	const item = list[draw(0, list.length)];
	if (item === undefined) {
		throw new Error("nothing to draw from");
	}
	return item;
}

export function rollTier(
	shares: RandomWeaponTierShares,
	draw: Draw = randomInt
): RandomWeaponTier {
	const total = shares.base + shares.mythic + shares.exotic;
	const at = (draw(0, CHANCE_PARTS) / CHANCE_PARTS) * total;
	if (at < shares.base) {
		return "base";
	}
	return at < shares.base + shares.mythic ? "mythic" : "exotic";
}

/**
 * Every class is as likely as the others, then every slot of the class, then
 * every weapon of the slot: the many melee weapons do not fill the inventory.
 */
export function rollBase(draw: Draw = randomInt): PoolWeapon {
	const classType = draw(1, 10);
	const ofClass = WEAPON_POOL.filter((w) => w.classType === classType);
	const slot = oneOf([...new Set(ofClass.map((w) => w.slot))], draw);
	return oneOf(
		ofClass.filter((w) => w.slot === slot),
		draw
	);
}

/** Steps per 1, by how a value is rolled. */
const STEPS: Readonly<Record<RollStat["unit"], number>> = {
	on: 1,
	percent: 100,
	whole: 1,
};

/** The range a stat is rolled in on this kind of weapon. */
export function rangeOf(
	stat: RollStat,
	{ kind }: Pick<PoolWeapon, "kind">,
	ranges: RandomWeaponSettings["ranges"]
): { best: number; worst: number } {
	const { best, worst } = ranges[stat.key] ?? stat.byKind?.[kind] ?? stat;
	return { best, worst };
}

interface RolledStat {
	roll: KeptWeaponRoll;
	stat: RollStat;
	value: number;
}

/** One stat with its value: every step of its range is as likely as the others. */
function rollStat(
	stat: RollStat,
	{ best, worst }: { best: number; worst: number },
	draw: Draw
): RolledStat {
	const per = STEPS[stat.unit];
	const from = Math.round(worst * per);
	const span = Math.round(best * per) - from;
	const step = draw(0, Math.abs(span) + 1);
	const quality = span === 0 ? 1 : step / Math.abs(span);
	return {
		roll: {
			best,
			good: stat.good,
			id: stat.id,
			quality: Math.round(quality * 100) / 100,
			...(stat.special ? { special: true } : {}),
			worst,
		},
		stat,
		value: (from + Math.sign(span) * step) / per,
	};
}

/** Takes `count` stats at random, never two of one group. */
function takeStats(
	from: readonly RollStat[],
	count: number,
	taken: Set<string>,
	draw: Draw
): RollStat[] {
	const chosen: RollStat[] = [];
	while (chosen.length < count) {
		const left = from.filter((stat) => !taken.has(stat.group));
		if (left.length === 0) {
			break;
		}
		const next = oneOf(left, draw);
		taken.add(next.group);
		chosen.push(next);
	}
	return chosen;
}

/**
 * "Rapid Rocket Launcher of Embers": the best roll in front of the weapon's
 * name, then the special effect or the second best roll behind it.
 */
function nameOf(weapon: PoolWeapon, rolled: readonly RolledStat[]): string {
	const good = rolled
		.filter(({ stat }) => stat.good && !stat.special)
		.sort((a, b) => b.roll.quality - a.roll.quality);
	const behind = rolled.find(({ stat }) => stat.special) ?? good[1];
	return [good[0]?.stat.word, weapon.name, behind?.stat.of]
		.filter(Boolean)
		.join(" ");
}

export interface RollOptions {
	draw?: Draw;
	settings: RandomWeaponSettings;
	source: RandomWeaponSource;
	tiers: RandomWeaponTierShares;
	/** Which weapon; absent: any. */
	weapon?: PoolWeapon;
}

/** A new weapon, ready to be saved with its copy. */
export function rollRandomWeapon({
	draw = randomInt,
	settings,
	source,
	tiers,
	weapon = rollBase(draw),
}: RollOptions): KeptWeapon {
	const drawn = rollTier(tiers, draw);
	// A Mythic robot also fits an Exotic, so without one for the tier only Base is
	// left (no weapon today: robots.test.ts).
	const tier = robotsFor(weapon, drawn).length > 0 ? drawn : "base";
	const { max, min } = settings.goodStats[tier];
	const can = statsFor(weapon);
	const taken = new Set<string>();
	const take = (count: number, which: (stat: RollStat) => boolean) =>
		takeStats(can.filter(which), count, taken, draw);
	// The special effect of an Exotic is one of its good stats.
	const special = take(tier === "exotic" ? 1 : 0, (stat) => stat.special);
	const good = take(
		draw(min, max + 1) - special.length,
		(stat) => stat.good && !stat.special
	);
	const bad = take(
		chance(settings.badChancePct, draw) ? 1 : 0,
		(stat) => !stat.good
	);
	const rolled = [...good, ...special, ...bad].map((stat) =>
		rollStat(stat, rangeOf(stat, weapon, settings.ranges), draw)
	);
	const attrs = rolled.map(({ stat, value }) => ({ id: stat.id, value }));
	const robot = drawRobot(weapon, tier, draw);
	return {
		attrs,
		classType: weapon.classType,
		defindex: weapon.defindex,
		entityClass: weapon.entityClass,
		maxDurability: settings.durability,
		rarity: weaponRarity({ attrs, source, tier }),
		...(robot ? { robot } : {}),
		rolls: rolled.map(({ roll }) => roll),
		slot: weapon.slot,
		source,
		tier,
		title: nameOf(weapon, rolled),
	};
}
