// The rules of the guild week as plain maths. The server is the judge; it
// should run these same numbers (or move this file to packages/contracts).

import type { BannerPattern, ContractReward, Medal } from "./types";

/** Percent of the goal where each medal sits (as the community goals). */
export const MEDAL_MARKS: Record<Medal, number> = {
	bronze: 50,
	gold: 150,
	silver: 100,
};
export const MEDALS: Medal[] = ["bronze", "silver", "gold"];
/** The bar runs to gold. */
export const BAR_MAX_PERCENT = MEDAL_MARKS.gold;

/** A member must add 2% of the goal to earn the personal rewards. */
export const MINIMUM_SHARE = 0.02;
/** One member can add at most 20% of the goal: gold needs 8 players. */
export const CAP_SHARE = 0.2;
/** Only the best 15 members' points make the guild's weekly score. */
export const COUNTED_MEMBERS = 15;
/** Goals are sized for the members on Monday, between 5 and 15. */
export const GOAL_SIZE_MIN = 5;
export const GOAL_SIZE_MAX = COUNTED_MEMBERS;
/** A new member's points start counting 24 hours after joining. */
export const NEW_MEMBER_WAIT_MS = 24 * 3_600_000;
/**
 * Officers have until Thursday 00:00 UTC to pick the third contract; after
 * that the "standard" choice is taken, so no guild is left with two.
 */
export const PICK_WINDOW_MS = 3 * 24 * 3_600_000;
/** Rivals: the two 4-week averages may differ by at most this share. */
export const RIVAL_SCORE_BAND = 0.25;

export const minimumFor = (goal: number): number =>
	Math.max(1, Math.ceil(goal * MINIMUM_SHARE));

export const capFor = (goal: number): number =>
	Math.max(minimumFor(goal), Math.floor(goal * CAP_SHARE));

/** What one member's work adds to the shared bar. */
export const countedPart = (raw: number, goal: number): number =>
	Math.max(0, Math.min(Math.floor(raw), capFor(goal)));

/** The shared bar: every member's counted part, added up. */
export const contractProgress = (raws: readonly number[], goal: number) =>
	raws.reduce((sum, raw) => sum + countedPart(raw, goal), 0);

/** Percent of the goal, not rounded, never above the end of the bar. */
export const percentOf = (progress: number, goal: number): number =>
	goal > 0 ? Math.min(BAR_MAX_PERCENT, (progress / goal) * 100) : 0;

/** Highest medal reached, or null below bronze. */
export function medalFor(progress: number, goal: number): Medal | null {
	if (goal <= 0) {
		return null;
	}
	let reached: Medal | null = null;
	for (const medal of MEDALS) {
		// Integer maths: 150 of 300 is bronze exactly, 149 is not.
		if (progress * 100 >= MEDAL_MARKS[medal] * goal) {
			reached = medal;
		}
	}
	return reached;
}

/** The next medal and how much is missing; null once gold is reached. */
export function nextMedal(
	progress: number,
	goal: number
): { medal: Medal; missing: number } | null {
	for (const medal of MEDALS) {
		const need = Math.ceil((MEDAL_MARKS[medal] * goal) / 100);
		if (progress < need) {
			return { medal, missing: need - progress };
		}
	}
	return null;
}

/**
 * What a contract has paid once `medal` is reached: each medal pays on top of
 * the ones before it. Null (no medal) pays nothing.
 */
export function rewardUpTo(
	rewards: Record<Medal, ContractReward>,
	medal: Medal | null
): ContractReward {
	const total: ContractReward = { battlepassXp: 0, credits: 0, guildXp: 0 };
	const reached = medal ? MEDALS.slice(0, MEDALS.indexOf(medal) + 1) : [];
	for (const m of reached) {
		total.battlepassXp += rewards[m].battlepassXp;
		total.credits += rewards[m].credits;
		total.guildXp += rewards[m].guildXp;
	}
	return total;
}

/** Did this member do enough to be paid for the contract? */
export const qualifies = (counted: number, goal: number): boolean =>
	counted >= minimumFor(goal);

/** Members the goal is sized for: the count on Monday, kept in 5 to 15. */
export const goalSize = (membersOnMonday: number): number =>
	Math.min(GOAL_SIZE_MAX, Math.max(GOAL_SIZE_MIN, membersOnMonday));

/** A goal from a per-player amount, rounded to a tidy number. */
export function scaledGoal(perPlayer: number, membersOnMonday: number): number {
	const raw = perPlayer * goalSize(membersOnMonday);
	const step = 10 ** Math.max(0, Math.floor(Math.log10(raw)) - 1);
	return Math.round(raw / step) * step;
}

/**
 * The guild's weekly score: the best 15 members' points. Returns the score
 * and the lowest points that still counted (the "cut").
 */
export function weekScore(points: readonly number[]): {
	counted: number;
	cut: number;
	score: number;
} {
	const best = points
		.filter((p) => p > 0)
		.sort((a, b) => b - a)
		.slice(0, COUNTED_MEMBERS);
	return {
		counted: best.length,
		cut: best.at(-1) ?? 0,
		score: best.reduce((sum, p) => sum + p, 0),
	};
}

/**
 * Does something earned at `earnedAt` count for the guild joined at
 * `joinedAt`? Not in the first 24 hours. Points already earned never move:
 * they stay with the guild they were earned in.
 */
export const countsForGuild = (joinedAt: number, earnedAt: number) =>
	earnedAt >= joinedAt + NEW_MEMBER_WAIT_MS;

/* ---------------------------------- levels --------------------------------- */

/** Guild XP for beating the week's rival. */
export const RIVAL_WIN_XP = 500;
/** Guild XP for finishing the week 1st, 2nd, 3rd. */
export const PODIUM_XP = [1000, 750, 500];

export const MAX_LEVEL = 30;
/** Guild XP to go from `level` to the next one. */
export const xpForLevel = (level: number): number => 1000 * level;

export function guildLevel(xp: number): {
	into: number;
	level: number;
	need: number;
} {
	let level = 1;
	let left = Math.max(0, Math.floor(xp));
	while (level < MAX_LEVEL && left >= xpForLevel(level)) {
		left -= xpForLevel(level);
		level += 1;
	}
	return level >= MAX_LEVEL
		? { into: 0, level, need: 0 }
		: { into: left, level, need: xpForLevel(level) };
}

export type UnlockKind = "pattern" | "shelf" | "tag" | "trim";
export interface Unlock {
	kind: UnlockKind;
	label: string;
	level: number;
	/** The banner pattern a "pattern" unlock is drawn with. */
	pattern?: BannerPattern;
	/** The look of the tag a "tag" unlock gives. */
	tagStyle?: "outlined" | "solid";
}

/** Levels unlock looks only: never power, credits or items. */
export const UNLOCKS: Unlock[] = [
	{
		kind: "pattern",
		label: "Choose your banner pattern",
		level: 2,
		pattern: "stripes",
	},
	{ kind: "tag", label: "Outlined tag", level: 3, tagStyle: "outlined" },
	{ kind: "shelf", label: "Shelf place 7", level: 4 },
	{ kind: "pattern", label: "Quartered banner", level: 5, pattern: "quarter" },
	{ kind: "trim", label: "Gold banner trim", level: 7 },
	{ kind: "shelf", label: "Shelf place 8", level: 8 },
	{ kind: "pattern", label: "Saltire banner", level: 10, pattern: "saltire" },
	{ kind: "tag", label: "Solid colour tag", level: 12, tagStyle: "solid" },
	{ kind: "shelf", label: "Shelf places 9 and 10", level: 15 },
];

export const nextUnlock = (level: number): Unlock | null =>
	UNLOCKS.find((u) => u.level > level) ?? null;

const BASE_SHELF_SLOTS = 6;
const SHELF_STEPS: [level: number, slots: number][] = [
	[4, 7],
	[8, 8],
	[15, 10],
];

/** Trophies the shelf can show at this level. */
export const shelfSlots = (level: number): number =>
	SHELF_STEPS.reduce(
		(slots, [at, total]) => (level >= at ? total : slots),
		BASE_SHELF_SLOTS
	);

/* ---------------------------------- rivals --------------------------------- */

export interface RivalCandidate {
	/** Members who earned a point last week. */
	active: number;
	/** Average weekly score of the last 4 weeks. */
	average: number;
	id: string;
	lastRivalId?: string | null;
}

const share = (a: number, b: number): number =>
	Math.abs(a - b) / Math.max(a, b, 1);

/** How far apart two guilds are: score first, active members second. */
export const rivalDistance = (a: RivalCandidate, b: RivalCandidate): number =>
	share(a.average, b.average) + share(a.active, b.active) / 2;

/**
 * Pairs guilds for the week. Strongest first, each takes the closest
 * unpaired guild within the score band that was not its rival last week.
 * Guilds nobody played in last week get no rival. Whoever is left has a
 * week without one.
 */
export function pairRivals(candidates: readonly RivalCandidate[]): {
	alone: string[];
	pairs: [string, string][];
} {
	const pool = candidates
		.filter((c) => c.active > 0)
		.sort((a, b) => b.average - a.average || a.id.localeCompare(b.id));
	const alone = candidates.filter((c) => c.active <= 0).map((c) => c.id);
	const pairs: [string, string][] = [];
	const taken = new Set<string>();
	for (const a of pool) {
		if (taken.has(a.id)) {
			continue;
		}
		taken.add(a.id);
		let best: RivalCandidate | null = null;
		for (const b of pool) {
			const fits =
				!taken.has(b.id) &&
				b.id !== a.lastRivalId &&
				a.id !== b.lastRivalId &&
				share(a.average, b.average) <= RIVAL_SCORE_BAND;
			if (fits && (!best || rivalDistance(a, b) < rivalDistance(a, best))) {
				best = b;
			}
		}
		if (best) {
			taken.add(best.id);
			pairs.push([a.id, best.id]);
		} else {
			alone.push(a.id);
		}
	}
	return { alone, pairs };
}

/* ---------------------------------- board ---------------------------------- */

/** Places moved since yesterday: positive is up, 0 is the same or new. */
export const placesMoved = (position: number, yesterday: number | null) =>
	yesterday === null ? 0 : yesterday - position;

/** Share of a head-to-head bar that is ours, 0 to 100. Even when both are 0. */
export const headToHead = (ours: number, theirs: number): number =>
	ours + theirs > 0 ? (ours / (ours + theirs)) * 100 : 50;
