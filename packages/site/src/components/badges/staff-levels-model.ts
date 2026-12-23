import {
	ADMIN_RANK_MIN_LEVEL,
	ADMIN_RANK_NAMES,
	ADMIN_RANKS,
	type AdminBadge,
	type AdminRank,
	adminXpForLevel,
} from "@hype/contracts/admin-xp";
import {
	CONTRIBUTOR_LEVELS,
	CONTRIBUTOR_POINTS,
	type ContributorLevel,
} from "@hype/contracts/contributor-levels";
import {
	DONOR_LEVELS,
	type DonorLevel,
	donorLevelLabel,
	donorStep,
} from "@hype/contracts/donor-levels";
import {
	type CommunityRole,
	ROLE_LEVELS,
	roleLevelLabel,
	roleLevelNeed,
	roleLevelStep,
} from "@hype/contracts/role-levels";

import { contributorStep } from "@/components/progression/level-badge-model";
import type { StaffLevelBadgeTarget } from "@/components/progression/staff-level-badge";
import { formatNumberFull } from "@/lib/format";

import { percentBetween } from "./badge-sheet";
import type { LadderSource } from "./badge-window-store";

/*
 * The team, contributor and donor levels (#1240) and the Hero, YouTube and
 * Twitch levels (#1431) as full ladders (#1430):
 * every rank or level there is, how each is reached, and where the holder
 * stands. Pure; staff-sheets.tsx puts them in the badge window, and the
 * profile's Medals card shows the ones reached.
 */

export interface StaffLadderStep {
	/** Under the badge on the card: "Warden Lv 9", "Builder Lv 3". */
	caption: string;
	/** How it is reached, in a sentence. */
	how: string;
	key: string;
	name: string;
	/** "Team levels 5 to 9", "15 to 39 points", "From US$25 in total". */
	range: string;
	target: StaffLevelBadgeTarget;
	/** "Team rank 2 of 6", "Contributor level 3 of 5". */
	tier: string;
}

export interface StaffLadder {
	/** Index of the holder's step. */
	current: number;
	id: CommunityRole | "contributor" | "donor" | "team";
	/** The way on: "675 team XP to team level 10." */
	next: string;
	/** What earns these levels. */
	note: string;
	/** From the last level to the next, 0 to 100; null when not public. */
	percent: number | null;
	/** Where the holder stands: "team level 9, 4,321 team XP". */
	standing: string;
	steps: StaffLadderStep[];
	title: string;
}

const fmt = formatNumberFull;

const plural = (n: number, one: string, many: string) =>
	`${fmt(n)} ${n === 1 ? one : many}`;

const points = (n: number) => plural(n, "point", "points");

/** Whole US dollars of a level's start. */
const dollars = (cents: number) => `US$${fmt(Math.round(cents / 100))}`;

function rankRange(index: number): string {
	const rank = ADMIN_RANKS[index] as AdminRank;
	const from = ADMIN_RANK_MIN_LEVEL[rank];
	const after = ADMIN_RANKS[index + 1];
	return after
		? `Team levels ${fmt(from)} to ${fmt(ADMIN_RANK_MIN_LEVEL[after] - 1)}`
		: `Team level ${fmt(from)} and up`;
}

/** The current rank's way on: the next level, and the next rank's start. */
function teamNext(badge: AdminBadge, index: number): string {
	const after = ADMIN_RANKS[index + 1];
	const rankLine = after
		? `${ADMIN_RANK_NAMES[after]} from team level ${fmt(ADMIN_RANK_MIN_LEVEL[after])}.`
		: "The top team rank.";
	if (badge.level === undefined || badge.xp === undefined) {
		return rankLine;
	}
	const missing = Math.max(0, adminXpForLevel(badge.level + 1) - badge.xp);
	return `${fmt(missing)} team XP to team level ${fmt(badge.level + 1)}. ${rankLine}`;
}

function teamStanding(badge: AdminBadge): string {
	if (badge.level === undefined) {
		return `${badge.rankName} rank`;
	}
	const xp = badge.xp === undefined ? "" : `, ${fmt(badge.xp)} team XP`;
	return `team level ${fmt(badge.level)}${xp}`;
}

/** Every team rank. */
export function teamLevels(badge: AdminBadge): StaffLadder {
	const current = Math.max(0, ADMIN_RANKS.indexOf(badge.rank));
	const { level, xp } = badge;
	return {
		current,
		id: "team",
		next: teamNext(badge, current),
		note: "Staff earn team XP for closed reports, decided appeals, bans and other moderation, time on the servers and hosted events.",
		percent:
			level === undefined || xp === undefined
				? null
				: percentBetween(
						xp,
						adminXpForLevel(level),
						adminXpForLevel(level + 1)
					),
		standing: teamStanding(badge),
		steps: ADMIN_RANKS.map((rank, index): StaffLadderStep => {
			const name = ADMIN_RANK_NAMES[rank];
			// Only the holder's own rank has a level on its plate.
			const own = index === current ? level : undefined;
			return {
				caption: own === undefined ? name : `${name} Lv ${fmt(own)}`,
				how: `${name} starts at team level ${fmt(ADMIN_RANK_MIN_LEVEL[rank])}.`,
				key: `team:${rank}`,
				name,
				range: rankRange(index),
				target:
					own === undefined
						? { kind: "admin", rank }
						: { kind: "admin", level: own, rank },
				tier: `Team rank ${fmt(index + 1)} of ${fmt(ADMIN_RANKS.length)}`,
			};
		}),
		title: "Team levels",
	};
}

function contributorStanding(level: ContributorLevel): string {
	const work = [
		level.mergedPrs > 0
			? plural(level.mergedPrs, "merged pull request", "merged pull requests")
			: "",
		level.completedIssues > 0
			? plural(level.completedIssues, "completed issue", "completed issues")
			: "",
	].filter(Boolean);
	return work.length > 0
		? `${points(level.points)}: ${work.join(" and ")}`
		: points(level.points);
}

/** Every contributor level. */
export function contributorLevels(level: ContributorLevel): StaffLadder {
	const current = contributorStep(level.level) - 1;
	const from = CONTRIBUTOR_LEVELS[current]?.points ?? 0;
	return {
		current,
		id: "contributor",
		next: level.next
			? `${points(Math.max(0, level.next.points - level.points))} to ${level.next.name}.`
			: "The top contributor level.",
		note: `Merged pull requests (${CONTRIBUTOR_POINTS.mergedPr} points each) and issues closed as completed (${CONTRIBUTOR_POINTS.completedIssue} point each) in titantf's public GitHub repositories, for players with a linked GitHub account.`,
		percent: level.next
			? percentBetween(level.points, from, level.next.points)
			: null,
		standing: contributorStanding(level),
		steps: CONTRIBUTOR_LEVELS.map((step, index): StaffLadderStep => {
			const after = CONTRIBUTOR_LEVELS[index + 1];
			return {
				caption: `${step.name} Lv ${fmt(step.level)}`,
				how: `${step.name} starts at ${points(step.points)}.`,
				key: `contributor:${step.level}`,
				name: step.name,
				range: after
					? `${fmt(step.points)} to ${points(after.points - 1)}`
					: `${points(step.points)} and up`,
				target: { kind: "contributor", level: step.level },
				tier: `Contributor level ${fmt(step.level)} of ${fmt(CONTRIBUTOR_LEVELS.length)}`,
			};
		}),
		title: "Contributor levels",
	};
}

/** Every donor level. The holder's total is private, so no progress. */
export function donorLevels(level: DonorLevel): StaffLadder {
	return {
		current: donorStep(level.level) - 1,
		id: "donor",
		next: level.next
			? `${level.next.name} from ${dollars(level.next.cents)} given in total.`
			: "The top donor level.",
		note: "Everything given to Titan over time counts: Titan+ and other payments, and items given to the trade bot. Only the level is public, never the total.",
		percent: null,
		standing: donorLevelLabel(level.level),
		steps: DONOR_LEVELS.map(
			(step): StaffLadderStep => ({
				caption: `${step.name} Lv ${fmt(step.level)}`,
				how: `Give ${dollars(step.cents)} or more in total.`,
				key: `donor:${step.level}`,
				name: step.name,
				range: `From ${dollars(step.cents)} in total`,
				target: { kind: "donor", level: step.level },
				tier: `Donor level ${fmt(step.level)} of ${fmt(DONOR_LEVELS.length)}`,
			})
		),
		title: "Donor levels",
	};
}

/** Every Hero, YouTube or Twitch level. */
export function communityLevels(
	role: CommunityRole,
	level: number
): StaffLadder {
	const { about, label, steps } = ROLE_LEVELS[role];
	const current = Math.max(1, roleLevelStep(level)) - 1;
	const after = steps[current + 1];
	return {
		current,
		id: role,
		next: after
			? `${after.name}: ${roleLevelNeed(role, after.level)}.`
			: `The top ${label} level.`,
		note: `${about} Staff can give a higher level by hand.`,
		percent: null,
		standing: roleLevelLabel(role, current + 1) ?? label,
		steps: steps.map((step): StaffLadderStep => {
			const need = roleLevelNeed(role, step.level);
			return {
				caption: `${step.name} Lv ${fmt(step.level)}`,
				how: `${need}.`,
				key: `${role}:${step.level}`,
				name: step.name,
				range: need,
				target: { kind: role, level: step.level },
				tier: `${label} level ${fmt(step.level)} of ${fmt(steps.length)}`,
			};
		}),
		title: `${label} levels`,
	};
}

/** The ladder of a team or role level. */
export function staffLadder(
	source: Exclude<LadderSource, { kind: "pass" }>
): StaffLadder {
	if (source.kind === "team") {
		return teamLevels(source.badge);
	}
	if (source.kind === "donor") {
		return donorLevels(source.level);
	}
	return source.kind === "contributor"
		? contributorLevels(source.level)
		: communityLevels(source.kind, source.level);
}
