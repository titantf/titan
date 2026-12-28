/*
 * Collector levels, for items (the collection book) and trading cards. Points:
 * one per item or card owned in each section or series it is in, plus a bonus
 * per finished one. Level n needs 5 n (n - 1) / 2 points (0, 5, 15, 30, ... 225 at 10),
 * so early levels come fast and there is no cap. Every five levels is a new
 * rank; owning everything there is to own makes you a Completionist.
 *
 * One copy for the server (GET /api/social/profiles/:steamId/levels) and the
 * web badges (apps/web level-badge-model.ts re-exports it). No imports: client
 * components load it (zod-free.test.ts).
 */

export type CollectorKind = "items" | "cards";

export const COLLECTOR_RANKS = [
	"Rookie",
	"Picker",
	"Hoarder",
	"Collector",
	"Curator",
	"Archivist",
] as const;

/** Bonus points for a finished collection section or card series. */
export const COLLECTOR_SET_BONUS: Record<CollectorKind, number> = {
	cards: 20,
	items: 25,
};

export interface CollectorSet {
	owned: number;
	total: number;
}

export interface CollectorProgress {
	/** Everything owned: every set finished. */
	complete: boolean;
	/** Points toward the next level, and the points that level needs. */
	into: number;
	level: number;
	need: number;
	points: number;
	rank: number;
	setsDone: number;
	/** Different items or cards owned. */
	unique: number;
}

/** Points needed to reach `level`. */
export const collectorPointsFor = (level: number): number =>
	(5 * level * (level - 1)) / 2;

export function collectorLevelFromPoints(points: number): number {
	const p = Math.max(0, Math.floor(points));
	// Solve 5 n (n - 1) / 2 <= p for the largest whole n.
	let n = Math.max(1, Math.floor((1 + Math.sqrt(1 + (8 * p) / 5)) / 2));
	while (collectorPointsFor(n + 1) <= p) {
		n += 1;
	}
	while (n > 1 && collectorPointsFor(n) > p) {
		n -= 1;
	}
	return n;
}

/**
 * Collector progress from what a player owns, set by set. `unique`: how many
 * different things that is, when one can be in more than one set.
 */
export function collectorProgress(
	kind: CollectorKind,
	sets: readonly CollectorSet[],
	unique?: number
): CollectorProgress {
	const real = sets.filter((s) => s.total > 0);
	const placed = real.reduce((sum, s) => sum + Math.min(s.owned, s.total), 0);
	const setsDone = real.filter((s) => s.owned >= s.total).length;
	const points = placed + setsDone * COLLECTOR_SET_BONUS[kind];
	const level = collectorLevelFromPoints(points);
	const base = collectorPointsFor(level);
	return {
		complete: real.length > 0 && setsDone === real.length,
		into: points - base,
		level,
		need: collectorPointsFor(level + 1) - base,
		points,
		rank: Math.min(COLLECTOR_RANKS.length - 1, Math.floor(level / 5)),
		setsDone,
		unique: unique ?? placed,
	};
}

/** A collector level as the level chips show it. */
export interface CollectorLevel {
	complete: boolean;
	level: number;
}

/**
 * The collector level of `sets`, or null when the player owns nothing toward
 * it (no point at all: the chip is left out).
 */
export function collectorLevel(
	kind: CollectorKind,
	sets: readonly CollectorSet[]
): CollectorLevel | null {
	const p = collectorProgress(kind, sets);
	return p.points > 0 ? { complete: p.complete, level: p.level } : null;
}

/**
 * A collector level with the counts behind it, as the levels read answers it,
 * so a profile's collector window (#1212) can show the progress to the next
 * level and rank. Every count here is public wherever the level is.
 */
export interface CollectorStanding extends CollectorLevel {
	points: number;
	/** Sections (items) or series (cards) there are to finish. */
	sets: number;
	setsDone: number;
	unique: number;
}

/** collectorLevel with its counts; null when the player owns nothing toward it. */
export function collectorStanding(
	kind: CollectorKind,
	sets: readonly CollectorSet[],
	unique?: number
): CollectorStanding | null {
	const p = collectorProgress(kind, sets, unique);
	if (p.points <= 0) {
		return null;
	}
	return {
		complete: p.complete,
		level: p.level,
		points: p.points,
		sets: sets.filter((s) => s.total > 0).length,
		setsDone: p.setsDone,
		unique: p.unique,
	};
}
