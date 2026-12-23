/*
 * The one list of levels of every role that has them (#1431): Contributor and
 * Donor (#676), Hero, YouTube and Twitch. Five levels each. What a level is
 * called, how it is earned and which badge it wears is read from here by the
 * profile, the badge window, the admin portal and the game.
 *
 * A level comes from two places and the higher one counts (`roleLevelOf`):
 *   - the automatic count of what titan.tf records for the role, and
 *   - a level staff set by hand, with a reason. It is a minimum: the count can
 *     still raise it, and never lowers it.
 *
 * What is counted:
 *   Contributor  points from GitHub (./contributor-levels.ts)
 *   Donor        the lifetime total given, in US cents (./donor-levels.ts)
 *   Hero         an accepted Hero application is level 1; the rest is by hand
 *   YouTube      approved sponsored videos; a YouTube creator tag is level 1
 *   Twitch       a Twitch creator tag is level 1; streams are not recorded, so
 *                the rest is by hand
 * A step with `need: null` is only ever set by staff.
 *
 * Admin levels are not here: they run on without an end (./admin-xp.ts).
 *
 * One copy for the server and the website. It imports only the other level
 * lists, so client components can load it (zod-free.test.ts).
 */
import { CONTRIBUTOR_LEVELS } from "./contributor-levels";
import { DONOR_LEVELS } from "./donor-levels";

export const LEVEL_ROLES = [
	"contributor",
	"donor",
	"hero",
	"youtube",
	"twitch",
] as const;
export type LevelRole = (typeof LEVEL_ROLES)[number];

export const ROLE_LEVEL_MAX = 5;

/** The roles whose level is only its number: no points and no total. */
export type CommunityRole = Exclude<LevelRole, "contributor" | "donor">;

/** A Hero, YouTube or Twitch level as a profile carries it. */
export interface CommunityLevel {
	/** 1 to 5. */
	level: number;
	role: CommunityRole;
}

export interface RoleLevelStep {
	/** 1 to 5. */
	level: number;
	name: string;
	/** The count that reaches it; null when only staff can set it. */
	need: number | null;
}

export interface RoleLevels {
	/** What the role is for, in one sentence. */
	about: string;
	/** The role's name: "Hero". */
	label: string;
	/** Level 1 first. */
	steps: readonly RoleLevelStep[];
}

export const ROLE_LEVELS: Record<LevelRole, RoleLevels> = {
	contributor: {
		about: "For work on Titan: code, issues and other help.",
		label: "Contributor",
		steps: CONTRIBUTOR_LEVELS.map(({ level, name, points }) => ({
			level,
			name,
			need: points,
		})),
	},
	donor: {
		about: "For everything given to Titan, added up over the years.",
		label: "Donor",
		steps: DONOR_LEVELS.map(({ cents, level, name }) => ({
			level,
			name,
			need: cents,
		})),
	},
	hero: {
		about: "For players who look after the community without being staff.",
		label: "Hero",
		steps: [
			{ level: 1, name: "Hero", need: 1 },
			{ level: 2, name: "Defender", need: null },
			{ level: 3, name: "Guardian", need: null },
			{ level: 4, name: "Champion", need: null },
			{ level: 5, name: "Icon", need: null },
		],
	},
	twitch: {
		about: "For streaming Titan on Twitch.",
		label: "Twitch",
		steps: [
			{ level: 1, name: "Streamer", need: 1 },
			{ level: 2, name: "Broadcaster", need: null },
			{ level: 3, name: "Entertainer", need: null },
			{ level: 4, name: "Headliner", need: null },
			{ level: 5, name: "Showstopper", need: null },
		],
	},
	youtube: {
		about: "For videos about Titan on YouTube.",
		label: "YouTube",
		steps: [
			{ level: 1, name: "YouTuber", need: 1 },
			{ level: 2, name: "Creator", need: 3 },
			{ level: 3, name: "Showrunner", need: 8 },
			{ level: 4, name: "Director", need: 20 },
			{ level: 5, name: "Star", need: 40 },
		],
	},
};

export const isLevelRole = (role: unknown): role is LevelRole =>
	(LEVEL_ROLES as readonly unknown[]).includes(role);

/** A level as a whole number from 1 to 5, or 0 for none. */
export function roleLevelStep(level: number | null | undefined): number {
	if (typeof level !== "number" || !Number.isFinite(level) || level < 1) {
		return 0;
	}
	return Math.min(ROLE_LEVEL_MAX, Math.floor(level));
}

/** The level a count reaches by itself, 0 below the first one. */
export function countedRoleLevel(
	role: LevelRole,
	count: number | null | undefined
): number {
	const total = typeof count === "number" && Number.isFinite(count) ? count : 0;
	let reached = 0;
	for (const step of ROLE_LEVELS[role].steps) {
		if (step.need !== null && total >= step.need) {
			reached = step.level;
		}
	}
	return reached;
}

/**
 * The level a player has, 0 for none: the higher of the automatic level and
 * the one staff set, so a level set by hand is never lowered by the count.
 */
export const roleLevelOf = (
	counted: number | null | undefined,
	byHand: number | null | undefined
): number => Math.max(roleLevelStep(counted), roleLevelStep(byHand));

/** The name of a level, null for no level: "Patron". */
export function roleLevelName(role: LevelRole, level: number): string | null {
	const step = roleLevelStep(level);
	return ROLE_LEVELS[role].steps[step - 1]?.name ?? null;
}

/** "Patron, Donor level 3", null for no level. */
export function roleLevelLabel(role: LevelRole, level: number): string | null {
	const name = roleLevelName(role, level);
	return name === null
		? null
		: `${name}, ${ROLE_LEVELS[role].label} level ${roleLevelStep(level)}`;
}

const BY_STAFF = "Given by staff";

/** What the count of a role reads as: "15 points", "US$75 given in total". */
const NEED_TEXT: Record<LevelRole, (need: number) => string> = {
	contributor: (n) => `${n} ${n === 1 ? "point" : "points"}`,
	donor: (n) => `US$${Math.round(n / 100)} given in total`,
	hero: () => "An accepted Hero application",
	twitch: () => "A Twitch creator tag",
	youtube: (n) =>
		n === 1
			? "A YouTube creator tag or 1 approved video"
			: `${n} approved videos`,
};

/** How a level is earned, for its row in a list of levels. */
export function roleLevelNeed(role: LevelRole, level: number): string {
	const need = ROLE_LEVELS[role].steps[roleLevelStep(level) - 1]?.need ?? null;
	return need === null ? BY_STAFF : NEED_TEXT[role](need);
}
