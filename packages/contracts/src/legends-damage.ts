// Defeat the 7 Legends as a community boss fight: everything a player does on
// any titan server deals damage to the legend at the front, the way a
// community goal adds up everyone's play. One table, read by the update page
// (the "Deal damage" list) and by the server when it turns game events into
// `legend:<legendId>` damage, so the page never promises a number the server
// does not pay.
//
// Sizing: an active player's 30 minute round (about 25 kills, 15 assists, two
// captures, a few buildings) deals about 1,500. A giant robot spawn with its
// default 20,000 health is still the biggest hit, so the boss waves on Mann vs.
// Machine and Attack on Teufort stay the heart of the fight.
import type { LegendClass } from "./legends-hunt";

/** Where a line of the table comes from: the game plugin or the site. */
export type LegendDamageOrigin = "game" | "site";

export interface LegendDamageRule {
	/**
	 * The source key: a Titan Law module code from the game plugin (`kill`,
	 * `heal`), or a site event (`finish_contract`).
	 */
	code: string;
	/** Damage dealt for every `per` of the source. */
	damage: number;
	/** The line on the page, as the player would say it. */
	label: string;
	origin: LegendDamageOrigin;
	/** Units of the source for one `damage` (1 for counts). */
	per: number;
	/** What `per` counts, for the page ("health healed"); empty for counts. */
	unit: string;
}

/**
 * The table, biggest hits first. `boss_damage` is the hit on the legend's own
 * giant robot (capped per hit by the plugin, `LEGEND_MAX_HIT`).
 */
export const LEGEND_DAMAGE_RULES = [
	{
		code: "boss_damage",
		damage: 1,
		label: "Hit its giant robot",
		origin: "game",
		per: 1,
		unit: "point of damage",
	},
	{
		code: "finish_contract",
		damage: 1000,
		label: "Finish a contract",
		origin: "site",
		per: 1,
		unit: "",
	},
	{
		code: "destroy_tank",
		damage: 500,
		label: "Destroy a tank",
		origin: "game",
		per: 1,
		unit: "",
	},
	{
		code: "capture_flag",
		damage: 300,
		label: "Capture the intelligence",
		origin: "game",
		per: 1,
		unit: "",
	},
	{
		code: "capture_point",
		damage: 200,
		label: "Capture a point",
		origin: "game",
		per: 1,
		unit: "",
	},
	{
		code: "capture_block",
		damage: 100,
		label: "Block a capture",
		origin: "game",
		per: 1,
		unit: "",
	},
	{
		code: "reset_bomb",
		damage: 100,
		label: "Reset the bomb",
		origin: "game",
		per: 1,
		unit: "",
	},
	{
		code: "destroy_building",
		damage: 50,
		label: "Destroy a building",
		origin: "game",
		per: 1,
		unit: "",
	},
	{
		code: "revive_player",
		damage: 50,
		label: "Revive a teammate",
		origin: "game",
		per: 1,
		unit: "",
	},
	{
		code: "kill",
		damage: 25,
		label: "Get a kill",
		origin: "game",
		per: 1,
		unit: "",
	},
	{
		code: "assist",
		damage: 10,
		label: "Get an assist",
		origin: "game",
		per: 1,
		unit: "",
	},
	{
		code: "heal",
		damage: 1,
		label: "Heal teammates",
		origin: "game",
		per: 20,
		unit: "health healed",
	},
] as const satisfies readonly LegendDamageRule[];

export type LegendDamageCode = (typeof LEGEND_DAMAGE_RULES)[number]["code"];

/** Weak point damage: this many times the table. */
export const LEGEND_WEAK_POINT_MULTIPLIER = 2;

/**
 * The weak point of a legend by its class: the play that beats that class in
 * TF2 counts double. A weak point is a Titan Law code, also when it is not a
 * line of the table (then it deals the multiplier per occurrence, see
 * `LEGEND_WEAK_POINT_BASE`).
 */
export const LEGEND_WEAK_POINTS: Record<
	LegendClass,
	{ code: string; label: string }
> = {
	demoman: { code: "kill_airborne", label: "Airborne kills" },
	engineer: { code: "destroy_building", label: "Destroying buildings" },
	heavy: { code: "headshot_damage", label: "Headshots" },
	medic: { code: "kill_crit", label: "Critical kills" },
	pyro: { code: "direct_projectile", label: "Direct hits" },
	scout: { code: "stun", label: "Stuns" },
	sniper: { code: "kill_crit", label: "Critical kills" },
	soldier: { code: "deflect", label: "Deflects" },
	spy: { code: "ignite", label: "Ignites" },
};

/**
 * A weak point that is not a line of the table deals this much before the
 * multiplier: 25 per occurrence like a kill, or 1 per 20 for an amount code
 * (headshot damage).
 */
export const LEGEND_WEAK_POINT_BASE: Record<
	string,
	{ damage: number; per: number }
> = {
	deflect: { damage: 25, per: 1 },
	direct_projectile: { damage: 25, per: 1 },
	headshot_damage: { damage: 1, per: 20 },
	ignite: { damage: 25, per: 1 },
	kill_airborne: { damage: 25, per: 1 },
	kill_crit: { damage: 25, per: 1 },
	stun: { damage: 25, per: 1 },
};

/** The table line of a code, or undefined. */
export function legendDamageRule(code: string): LegendDamageRule | undefined {
	return LEGEND_DAMAGE_RULES.find((rule) => rule.code === code);
}

/** The weak point of a legend, or null while its class is not known. */
export function legendWeakPoint(
	className: LegendClass | null
): { code: string; label: string } | null {
	return className ? LEGEND_WEAK_POINTS[className] : null;
}

/**
 * Damage on a legend of class `className` for `amount` of `code` (a count or
 * an amount). Whole numbers only; 0 for a code that deals none, an unknown
 * class or a non-positive amount.
 */
export function legendDamageFor(
	code: string,
	amount: number,
	className: LegendClass | null
): number {
	if (!(Number.isFinite(amount) && amount > 0)) {
		return 0;
	}
	const weak = legendWeakPoint(className)?.code === code;
	const rate =
		legendDamageRule(code) ?? (weak ? LEGEND_WEAK_POINT_BASE[code] : undefined);
	if (!rate) {
		return 0;
	}
	const base = Math.floor((amount * rate.damage) / rate.per);
	return weak ? base * LEGEND_WEAK_POINT_MULTIPLIER : base;
}

/** The two fields the front and next picks read. */
interface FrontCandidate {
	slot: number;
	status: "asleep" | "awake" | "beaten" | "escaped";
}

/**
 * The legend at the front: the awake one with the lowest slot (the longest
 * awake). Everything players do hits it; a hit on a legend's own giant robot
 * still hits that legend. Null while none is awake.
 */
export function frontLegend<T extends FrontCandidate>(
	legends: readonly T[]
): T | null {
	let front: T | null = null;
	for (const legend of legends) {
		if (legend.status === "awake" && (!front || legend.slot < front.slot)) {
			front = legend;
		}
	}
	return front;
}

/** The next legend to wake (asleep, lowest slot), or null. */
export function nextLegend<T extends FrontCandidate>(
	legends: readonly T[]
): T | null {
	let next: T | null = null;
	for (const legend of legends) {
		if (legend.status === "asleep" && (!next || legend.slot < next.slot)) {
			next = legend;
		}
	}
	return next;
}
