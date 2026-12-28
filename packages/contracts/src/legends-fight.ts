// Defeat the 7 Legends as a community contract (#775), after Renown's
// community goal: every legend fights in phases by how much of its bar is
// left, the community gets three orders a day, a vote picks the fight's
// modifier, and everyone who hit a legend is paid XP by contributor tier,
// win or lose. Pure: the API, the jobs, the game plugin's text and the tests
// share it. Exported through ./legends-hunt.
import { z } from "zod";

import { legendDamageFor, legendWeakPoint } from "./legends-damage";
import {
	legendEscortSchema,
	legendHealEventSchema,
	legendSabotageSchema,
} from "./legends-heal";
import type { LegendClass } from "./legends-hunt";

export { legendHealthPercent } from "./legend-health";

const DAY_MS = 86_400_000;

/* --------------------------------- phases --------------------------------- */

/**
 * A legend's phases, in order. A phase never goes back: a heal that lifts
 * the bar above a line keeps the deeper phase (no flapping at a line).
 */
export const LEGEND_PHASES = ["armour", "weakPoint", "lastStand"] as const;
export type LegendPhase = (typeof LEGEND_PHASES)[number];

export interface LegendPhaseInfo {
	/** The phase starts when the share of the bar left falls below this. */
	below: number;
	label: string;
	text: string;
}

export const LEGEND_PHASE_INFO: Record<LegendPhase, LegendPhaseInfo> = {
	armour: {
		below: 1.01,
		label: "Armour",
		text: "Its armour takes a fifth off everything except its weak point.",
	},
	lastStand: {
		below: 0.25,
		label: "Last stand",
		text: "A lost wave heals it twice as much, and a robot kill counts double.",
	},
	weakPoint: {
		below: 0.6,
		label: "Weak point",
		text: "Its armour is off: its weak point counts triple.",
	},
};

/** Play other than the weak point counts this much in the armour phase. */
export const LEGEND_ARMOUR_SHARE = 0.8;
/** The weak point (already ×2) counts ×1.5 more in the weak point phase: ×3. */
export const LEGEND_WEAK_PHASE_BONUS = 1.5;
/** A lost wave heals this many times more in the last stand. */
export const LEGEND_LAST_STAND_HEAL = 2;
/** A robot kill counts this many times more in the last stand. */
export const LEGEND_LAST_STAND_KILL = 2;

/** The phase for the bar left (pure; not the stored, never-going-back one). */
export function legendPhaseAt(health: number, maxHealth: number): LegendPhase {
	const left = maxHealth > 0 ? health / maxHealth : 0;
	if (left < LEGEND_PHASE_INFO.lastStand.below) {
		return "lastStand";
	}
	if (left < LEGEND_PHASE_INFO.weakPoint.below) {
		return "weakPoint";
	}
	return "armour";
}

/** A stored phase (missing on old rows = armour). */
export function legendPhaseOf(value: unknown): LegendPhase {
	return LEGEND_PHASES.find((p) => p === value) ?? "armour";
}

/** The later of two phases. */
export function deeperLegendPhase(a: LegendPhase, b: LegendPhase): LegendPhase {
	return LEGEND_PHASES.indexOf(a) >= LEGEND_PHASES.indexOf(b) ? a : b;
}

/* ---------------------------------- vote ---------------------------------- */

/** The two ways the community may fight a legend, picked by vote. */
export const LEGEND_MODIFIERS = ["bounty", "rally"] as const;
export type LegendModifier = (typeof LEGEND_MODIFIERS)[number];

export const LEGEND_MODIFIER_INFO: Record<
	LegendModifier,
	{ label: string; text: string }
> = {
	bounty: {
		label: "Bounty",
		text: "Every robot kill takes three times its chunk of the bar.",
	},
	rally: {
		label: "Rally",
		text: "Everything else you play counts a quarter more.",
	},
};

/** The vote is open this long from the legend's wake. */
export const LEGEND_VOTE_MS = DAY_MS;
/** A robot kill counts this many times more with Bounty. */
export const LEGEND_BOUNTY_KILL = 3;
/** Play counts this many times more with Rally. */
export const LEGEND_RALLY_PLAY = 1.25;

export function legendVoteClosesAt(wakesAt: Date): Date {
	return new Date(wakesAt.getTime() + LEGEND_VOTE_MS);
}

/** A stored modifier, or null (none until the vote closed). */
export function legendModifierOf(value: unknown): LegendModifier | null {
	return LEGEND_MODIFIERS.find((m) => m === value) ?? null;
}

/** The winner of a closed vote: most votes; a tie or no votes is Rally. */
export function legendVoteWinner(
	votes: Partial<Record<LegendModifier, number>>
): LegendModifier {
	return (votes.bounty ?? 0) > (votes.rally ?? 0) ? "bounty" : "rally";
}

/**
 * How a closed vote went, for its news post: the headline ("Bounty wins the
 * vote") and the result ("Bounty (2 of 3 votes)."). A tie and a vote nobody
 * joined say so, instead of "wins the vote (0 of 0 votes)".
 */
export function legendVoteResult(
	votes: Partial<Record<LegendModifier, number>>
): { headline: string; result: string; winner: LegendModifier } {
	const winner = legendVoteWinner(votes);
	const { label } = LEGEND_MODIFIER_INFO[winner];
	const bounty = votes.bounty ?? 0;
	const rally = votes.rally ?? 0;
	const total = bounty + rally;
	if (total === 0) {
		return {
			headline: `${label} holds, with no votes`,
			result: `nobody voted, so ${label} holds.`,
			winner,
		};
	}
	if (bounty === rally) {
		return {
			headline: `${label} takes a tied vote`,
			result: `${label} takes the ${bounty} to ${rally} tie.`,
			winner,
		};
	}
	const count = total === 1 ? "1 vote" : `${total} votes`;
	return {
		headline: `${label} wins the vote`,
		result: `${label} (${votes[winner] ?? 0} of ${count}).`,
		winner,
	};
}

/* --------------------------------- damage --------------------------------- */

export interface LegendFightState {
	modifier: LegendModifier | null;
	phase: LegendPhase;
}

/** Damage of `amount` of a play code on a legend in this phase and modifier. */
export function legendPlayDamage(
	code: string,
	amount: number,
	className: LegendClass | null,
	fight: LegendFightState
): number {
	const base = legendDamageFor(code, amount, className);
	if (base <= 0) {
		return 0;
	}
	const weak = legendWeakPoint(className)?.code === code;
	let factor = 1;
	if (fight.phase === "armour" && !weak) {
		factor *= LEGEND_ARMOUR_SHARE;
	}
	if (fight.phase === "weakPoint" && weak) {
		factor *= LEGEND_WEAK_PHASE_BONUS;
	}
	if (fight.modifier === "rally") {
		factor *= LEGEND_RALLY_PLAY;
	}
	return Math.floor(base * factor);
}

/** Share of the bar a robot kill takes (on top of the hits that killed it). */
export const LEGEND_KILL_SHARE = 0.002;

/** The bar a robot kill takes, for the killer. */
export function legendKillChunk(
	maxHealth: number,
	fight: LegendFightState
): number {
	let factor = 1;
	if (fight.phase === "lastStand") {
		factor *= LEGEND_LAST_STAND_KILL;
	}
	if (fight.modifier === "bounty") {
		factor *= LEGEND_BOUNTY_KILL;
	}
	return Math.round(maxHealth * LEGEND_KILL_SHARE * factor);
}

/** What a lost wave heals (`share` of the bar, twice in the last stand). */
export function legendWaveHeal(
	maxHealth: number,
	share: number,
	phase: LegendPhase
): number {
	const factor = phase === "lastStand" ? LEGEND_LAST_STAND_HEAL : 1;
	return Math.round(maxHealth * share * factor);
}

/* --------------------------------- orders --------------------------------- */

/**
 * What an order can ask: `robot` is beating the legend's robot (a kill on any
 * server), the others are play codes of the damage table (the amount the game
 * reports: a count, or health for `heal`).
 */
export const LEGEND_ORDER_CODES = [
	"robot",
	"kill",
	"assist",
	"heal",
	"capture_point",
	"destroy_tank",
] as const;
export type LegendOrderCode = (typeof LEGEND_ORDER_CODES)[number];

/**
 * Goals, sized from a normal day of play on the titan servers (counted
 * 18-19 Dec: about 11,600 kills, 5,500 assists, 2.26M healing, 600 point
 * captures and 490 tanks): an order is a day's push, not a given.
 */
export const LEGEND_ORDER_INFO: Record<
	LegendOrderCode,
	{ goal: number; label: string }
> = {
	assist: { goal: 5000, label: "Get 5,000 assists" },
	capture_point: { goal: 500, label: "Capture 500 control points" },
	destroy_tank: { goal: 400, label: "Destroy 400 tanks" },
	heal: { goal: 2_000_000, label: "Heal 2,000,000 health" },
	kill: { goal: 10_000, label: "Get 10,000 kills" },
	robot: { goal: 100, label: "Beat its robot 100 times" },
};

/** Orders a day: the robot order and two drawn from the rest. */
export const LEGEND_ORDERS_PER_DAY = 3;
/** A filled order takes this share of the bar. */
export const LEGEND_ORDER_FILL_SHARE = 0.02;
/** A missed order heals this share of the bar. */
export const LEGEND_ORDER_MISS_SHARE = 0.01;
/**
 * An order made more than this many hours after its day began (the legend's
 * turn came late, or the one before it fell mid-day) closes without a heal
 * when it is missed: a short day is no fair miss.
 */
export const LEGEND_ORDER_LATE_HOURS = 6;

export const LEGEND_ORDER_STATUSES = [
	"open",
	"filled",
	"missed",
	/** Not reached, and no heal: it came late, the legend fell or the event ended. */
	"closed",
] as const;
export type LegendOrderStatus = (typeof LEGEND_ORDER_STATUSES)[number];

/** The order day of `at`: whole days since the hunt's launch (0 before it). */
export function legendOrderDay(launchAt: Date, at: Date): number {
	return Math.max(0, Math.floor((at.getTime() - launchAt.getTime()) / DAY_MS));
}

/** When an order day ends. */
export function legendOrderDayEnd(launchAt: Date, day: number): Date {
	return new Date(launchAt.getTime() + (day + 1) * DAY_MS);
}

/** The clock time an order day ends at ("00:00 UTC"); progress after it is not counted. */
export function legendOrderEndText(endsAt: Date | string): string {
	return `${new Date(endsAt).toISOString().slice(11, 16)} UTC`;
}

/** Whether an order made at `madeAt` came too late in its day to heal when missed. */
export function legendOrderIsLate(madeAt: Date, endsAt: Date): boolean {
	const late = LEGEND_ORDER_LATE_HOURS * 3_600_000;
	return madeAt.getTime() - (endsAt.getTime() - DAY_MS) > late;
}

const HASH_MOD = 2_147_483_647;

/** A polynomial string hash, for a fixed draw everyone can recompute. */
function hash(text: string): number {
	let h = 7;
	for (let i = 0; i < text.length; i += 1) {
		h = (h * 131 + text.charCodeAt(i)) % HASH_MOD;
	}
	return h;
}

/** The orders of a legend on a day: the robot order first, then two drawn. */
export function legendOrderCodes(
	legendKey: string,
	day: number
): LegendOrderCode[] {
	const rest = LEGEND_ORDER_CODES.filter((c) => c !== "robot");
	const h = hash(`${legendKey}:${day}`);
	const first = rest[h % rest.length] as LegendOrderCode;
	const others = rest.filter((c) => c !== first);
	const second = others[Math.floor(h / rest.length) % others.length];
	return ["robot", first, second as LegendOrderCode];
}

/* ---------------------------------- tiers --------------------------------- */

export const LEGEND_TIER_IDS = [
	"bronze",
	"silver",
	"gold",
	"australium",
] as const;
export type LegendTierId = (typeof LEGEND_TIER_IDS)[number];

export interface LegendTier {
	id: LegendTierId;
	label: string;
	/** Damage on one legend to reach the tier. */
	minDamage: number;
	/** XP paid once the legend is beaten or got away. */
	xp: number;
}

/** Contributor tiers, lowest first. */
export const LEGEND_TIERS: readonly LegendTier[] = [
	{ id: "bronze", label: "Bronze", minDamage: 1000, xp: 250 },
	{ id: "silver", label: "Silver", minDamage: 10_000, xp: 750 },
	{ id: "gold", label: "Gold", minDamage: 50_000, xp: 2000 },
	{ id: "australium", label: "Australium", minDamage: 150_000, xp: 5000 },
];

/** The highest tier `damage` reaches on a legend, or null. */
export function legendTierOf(damage: number): LegendTier | null {
	let best: LegendTier | null = null;
	for (const tier of LEGEND_TIERS) {
		if (damage >= tier.minDamage) {
			best = tier;
		}
	}
	return best;
}

/** The tier after `damage` and the damage still to deal; null at the top. */
export function legendNextTier(
	damage: number
): { tier: LegendTier; toGo: number } | null {
	const tier = LEGEND_TIERS.find((t) => damage < t.minDamage);
	return tier ? { tier, toGo: tier.minDamage - Math.max(0, damage) } : null;
}

/* --------------------------------- schemas -------------------------------- */

export const legendOrderSchema = z.object({
	code: z.enum(LEGEND_ORDER_CODES),
	/** End of the order's day. */
	endsAt: z.string(),
	goal: z.number().int(),
	label: z.string(),
	progress: z.number().int(),
	status: z.enum(LEGEND_ORDER_STATUSES),
});
export type LegendOrder = z.infer<typeof legendOrderSchema>;

export const legendVoteOptionSchema = z.object({
	id: z.enum(LEGEND_MODIFIERS),
	label: z.string(),
	text: z.string(),
	votes: z.number().int(),
});

export const legendVoteSchema = z.object({
	closesAt: z.string(),
	open: z.boolean(),
	options: z.array(legendVoteOptionSchema),
	/** The modifier in force once the vote closed, else null. */
	winner: z.enum(LEGEND_MODIFIERS).nullable(),
});
export type LegendVote = z.infer<typeof legendVoteSchema>;

/** The fight of an awake legend (null while it sleeps). */
export const legendFightSchema = z.object({
	/** The healer escort while it lives (#1002, ./legends-heal.ts), else null. */
	escort: legendEscortSchema.nullable().default(null),
	/** The legend's recent heals, newest first, at most 20. */
	heals: z.array(legendHealEventSchema).default([]),
	/** Today's orders, the robot order first. */
	orders: z.array(legendOrderSchema),
	phase: z.enum(LEGEND_PHASES),
	phaseLabel: z.string(),
	phaseText: z.string(),
	/** A sabotage order open, or one nobody stopped (regen sped up), else null. */
	sabotage: legendSabotageSchema.nullable().default(null),
	vote: legendVoteSchema,
});
export type LegendFight = z.infer<typeof legendFightSchema>;

/** `POST /api/legends/vote`: one vote per account and legend, changeable while open. */
export const legendVoteInputSchema = z.object({
	choice: z.enum(LEGEND_MODIFIERS),
	slot: z.number().int().min(1).max(7),
});
export type LegendVoteInput = z.infer<typeof legendVoteInputSchema>;
