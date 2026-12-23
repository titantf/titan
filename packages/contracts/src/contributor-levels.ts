/*
 * Contributor levels (#676): a player's GitHub work in the public titantf
 * repositories, counted by the GitHub sync (apps/server/src/services/github/
 * contributor-levels.ts) for players with a linked GitHub account.
 *
 * Points: a merged pull request is 3, an issue they opened that was closed as
 * completed is 1. Five levels, Contributor at 1 point up to Architect at 100.
 * Bots never count, nor do items labelled duplicate, invalid, spam, wontfix or
 * not planned, nor issues closed as not planned or duplicate.
 *
 * One copy for the server and the website. No imports: client components load
 * it (zod-free.test.ts).
 */

export const CONTRIBUTOR_POINTS = { completedIssue: 1, mergedPr: 3 } as const;

export const CONTRIBUTOR_LEVELS = [
	{ level: 1, name: "Contributor", points: 1 },
	{ level: 2, name: "Tinkerer", points: 5 },
	{ level: 3, name: "Builder", points: 15 },
	{ level: 4, name: "Engineer", points: 40 },
	{ level: 5, name: "Architect", points: 100 },
] as const;

export type ContributorLevelName = (typeof CONTRIBUTOR_LEVELS)[number]["name"];

/** Lower case. An item with any of these labels does not count. */
export const CONTRIBUTOR_EXCLUDED_LABELS: readonly string[] = [
	"duplicate",
	"invalid",
	"not planned",
	"spam",
	"won't fix",
	"wontfix",
];

export interface ContributorCounts {
	/** Issues they opened, closed as completed. */
	completedIssues: number;
	mergedPrs: number;
}

export interface ContributorLevel extends ContributorCounts {
	/** 1 to 5. */
	level: number;
	name: ContributorLevelName;
	/** The next level and the points it needs; null at the top. */
	next: { name: ContributorLevelName; points: number } | null;
	points: number;
}

const count = (n: unknown): number =>
	typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;

export function contributorPoints(counts: Partial<ContributorCounts>): number {
	return (
		count(counts.mergedPrs) * CONTRIBUTOR_POINTS.mergedPr +
		count(counts.completedIssues) * CONTRIBUTOR_POINTS.completedIssue
	);
}

/** The level the counts reach, or null below the first level's point. */
export function contributorLevelFor(
	counts: Partial<ContributorCounts> | null | undefined
): ContributorLevel | null {
	if (!counts) {
		return null;
	}
	const points = contributorPoints(counts);
	let index = -1;
	for (const [i, step] of CONTRIBUTOR_LEVELS.entries()) {
		if (points >= step.points) {
			index = i;
		}
	}
	const reached = CONTRIBUTOR_LEVELS[index];
	if (!reached) {
		return null;
	}
	const next = CONTRIBUTOR_LEVELS[index + 1];
	return {
		completedIssues: count(counts.completedIssues),
		level: reached.level,
		mergedPrs: count(counts.mergedPrs),
		name: reached.name,
		next: next ? { name: next.name, points: next.points } : null,
		points,
	};
}

/**
 * `level` raised to at least `least`, the level staff set by hand (#1431): the
 * counts and points stay what they are. Unchanged when it is already as high.
 */
export function raiseContributorLevel(
	level: ContributorLevel | null,
	least: number
): ContributorLevel | null {
	const step = CONTRIBUTOR_LEVELS.find((s) => s.level === least);
	if (!step || (level && level.level >= step.level)) {
		return level;
	}
	const next = CONTRIBUTOR_LEVELS.find((s) => s.level === least + 1);
	return {
		completedIssues: level?.completedIssues ?? 0,
		level: step.level,
		mergedPrs: level?.mergedPrs ?? 0,
		name: step.name,
		next: next ? { name: next.name, points: next.points } : null,
		points: level?.points ?? 0,
	};
}

const plural = (n: number, one: string, many: string) =>
	`${n} ${n === 1 ? one : many}`;

/**
 * "Builder, contributor level 3: 4 merged pull requests and 3 completed
 * issues (15 points)". A level staff set without any counted work is its name
 * and number only.
 */
export function contributorLevelLabel(level: ContributorLevel): string {
	const parts = [
		level.mergedPrs > 0
			? plural(level.mergedPrs, "merged pull request", "merged pull requests")
			: "",
		level.completedIssues > 0
			? plural(level.completedIssues, "completed issue", "completed issues")
			: "",
	].filter(Boolean);
	const head = `${level.name}, contributor level ${level.level}`;
	if (parts.length === 0) {
		return head;
	}
	return `${head}: ${parts.join(" and ")} (${plural(level.points, "point", "points")})`;
}
