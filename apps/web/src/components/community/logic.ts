/**
 * Pure helpers for the community goals look: numbers and copy.
 * No React here, so `community.test.ts` runs them as is.
 */

import { fullNumber } from "@hype/contracts/number-format";
import { SEASON_QUALIFY_HOURS } from "@hype/contracts/season-goal";

import type { CommunityMilestone, CommunityTrack } from "./types";

/** 1,284 */
export function formatWhole(n: number): string {
	return Number.isFinite(n) ? fullNumber(Math.floor(n)) : "0";
}

/** How far `current` is towards `goal`, in percent. Unclamped: 160 is fine. */
export function percentOf(current: number, goal: number): number {
	if (!(Number.isFinite(current) && Number.isFinite(goal)) || goal <= 0) {
		return 0;
	}
	return Math.max(0, (current / goal) * 100);
}

/** The percent shown in words: rounded down, so 99.6 is "99%". */
export function shownPercent(percent: number): number {
	return Number.isFinite(percent) ? Math.max(0, Math.floor(percent)) : 0;
}

/** Milestones in meter order. */
export function sortMilestones<T extends Pick<CommunityMilestone, "percent">>(
	milestones: T[]
): T[] {
	return milestones.toSorted((a, b) => a.percent - b.percent);
}

/** The lowest milestone not reached yet, or null when all are. */
export function nextMilestone<T extends CommunityMilestone>(
	milestones: T[]
): T | null {
	return sortMilestones(milestones).find((m) => !m.reached) ?? null;
}

/** Milestones reached now that were not in `before` (percents). */
export function freshlyReached<T extends CommunityMilestone>(
	before: ReadonlySet<number>,
	milestones: T[]
): T[] {
	return sortMilestones(milestones).filter(
		(m) => m.reached && !before.has(m.percent)
	);
}

/** "Add 1,200 more damage to qualify", or the qualified line. */
export function weeklyQualifyText(
	you: { qualifies: boolean; needed: number } | null,
	unit: string
): string {
	if (!you) {
		return "Sign in to see your part and whether you qualify.";
	}
	if (you.qualifies || you.needed <= 0) {
		return "You qualify. Every milestone the community reaches pays you.";
	}
	return `Add ${formatWhole(Math.ceil(you.needed))} more ${unit} to qualify`;
}

function hours(n: number): string {
	const rounded = Math.ceil(n * 10) / 10;
	return `${rounded} ${rounded === 1 ? "hour" : "hours"}`;
}

/** The season's qualify line: hours first, then a contribution. */
export function seasonQualifyText(
	you: { hours: number; qualifies: boolean; contributed: boolean } | null
): string {
	if (!you) {
		return "Sign in to see whether you qualify.";
	}
	if (you.qualifies) {
		return "You qualify. Every milestone the community reaches pays you.";
	}
	const left = Math.max(0, SEASON_QUALIFY_HOURS - you.hours);
	if (left > 0 && !you.contributed) {
		return `Play ${hours(left)} more and help any track to qualify`;
	}
	if (left > 0) {
		return `Play ${hours(left)} more this season to qualify`;
	}
	return "Help any track to qualify";
}

/** "31h left", "45m left"; null once it has passed. */
export function shortLeft(iso: string | null, now = Date.now()): string | null {
	if (!iso) {
		return null;
	}
	const ms = new Date(iso).getTime() - now;
	if (!Number.isFinite(ms) || ms <= 0) {
		return null;
	}
	const minutes = Math.floor(ms / 60_000);
	if (minutes >= 60) {
		return `${Math.floor(minutes / 60)}h left`;
	}
	return `${Math.max(1, minutes)}m left`;
}

/** The live banner: "Double XP for everyone, 31h left". */
export function boostBannerText(
	until: string | null,
	now = Date.now(),
	boost = "Double XP"
): string | null {
	const left = shortLeft(until, now);
	return left ? `${boost} for everyone, ${left}` : null;
}

/** A track's percent of its own goal. */
export function trackPercent(track: CommunityTrack): number {
	return percentOf(track.current, track.goal);
}

/**
 * The track holding the season back: the lowest, if it trails the average
 * by more than 10 points. Null when the tracks run level.
 */
export function laggingTrack(tracks: CommunityTrack[]): CommunityTrack | null {
	if (tracks.length < 2) {
		return null;
	}
	const pcts = tracks.map(trackPercent);
	const avg = pcts.reduce((a, b) => a + b, 0) / pcts.length;
	let low = 0;
	for (let i = 1; i < pcts.length; i += 1) {
		if ((pcts[i] ?? 0) < (pcts[low] ?? 0)) {
			low = i;
		}
	}
	return avg - (pcts[low] ?? 0) > 10 ? (tracks[low] ?? null) : null;
}
