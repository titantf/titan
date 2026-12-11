/**
 * Pure helpers for the community goals look: numbers, meter maths and copy.
 * No React here, so `community.test.ts` runs them as is.
 */

import type { CommunityMilestone, CommunityTrack } from "./types";

const whole = new Intl.NumberFormat("en-US");

/** 1,284 */
export function formatWhole(n: number): string {
	return Number.isFinite(n) ? whole.format(Math.floor(n)) : "0";
}

const UNITS: [number, string][] = [
	[1e12, "T"],
	[1e9, "B"],
	[1e6, "M"],
	[1e3, "K"],
];

/**
 * 31.2M, 50M, 12.4K, 9,999. One decimal, rounded down, so a total never
 * reads as the goal before it is: 49,960,000 is "49.9M", not "50M".
 */
export function formatCompact(n: number): string {
	if (!Number.isFinite(n)) {
		return "0";
	}
	const sign = n < 0 ? "-" : "";
	const abs = Math.abs(n);
	if (abs < 10_000) {
		return sign + formatWhole(abs);
	}
	for (const [size, suffix] of UNITS) {
		if (abs >= size) {
			const tenths = Math.floor((abs / size) * 10) / 10;
			const text = tenths >= 100 ? String(Math.floor(tenths)) : String(tenths);
			return `${sign}${text}${suffix}`;
		}
	}
	return sign + formatWhole(abs);
}

/** How far `current` is towards `goal`, in percent. Unclamped: 160 is fine. */
export function percentOf(current: number, goal: number): number {
	if (!(Number.isFinite(current) && Number.isFinite(goal)) || goal <= 0) {
		return 0;
	}
	return Math.max(0, (current / goal) * 100);
}

/**
 * A percent the meter can draw: 0 to `max`. `max` is the end of the meter,
 * past 100 when there are stretch milestones (150 weekly, 125 season).
 */
export function clampPercent(percent: number, max = 100): number {
	if (!Number.isFinite(percent) || percent <= 0) {
		return 0;
	}
	return Math.min(percent, Math.max(max, 0));
}

/** The meter's end: 100, or the highest stretch milestone past it. */
export function meterMax(milestones: Pick<CommunityMilestone, "percent">[]) {
	let max = 100;
	for (const m of milestones) {
		if (Number.isFinite(m.percent) && m.percent > max) {
			max = m.percent;
		}
	}
	return max;
}

/** Where on the meter (0 to 100% of its width) a percent sits. */
export function meterPosition(percent: number, max: number): number {
	if (max <= 0) {
		return 0;
	}
	return (clampPercent(percent, max) / max) * 100;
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

/** "100%, Legendary chest", or "All milestones reached". */
export function nextMilestoneText(milestones: CommunityMilestone[]): string {
	const next = nextMilestone(milestones);
	return next ? `${next.percent}%, ${next.reward}` : "All milestones reached";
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

/** The least a player must add to qualify for the weekly goal. */
export function qualifyThreshold(goal: number): number {
	return Math.max(1, Math.ceil(Math.max(0, goal) * 0.001));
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

/** Season hours needed to qualify. */
export const SEASON_QUALIFY_HOURS = 2;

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

/**
 * When (ms into a fill of `duration`) the fill passes `at` of its final
 * width, for an ease-out cubic fill. Reached milestones stamp as it passes.
 */
export function passTime(at: number, duration: number): number {
	const p = Math.min(1, Math.max(0, at));
	return Math.round((1 - (1 - p) ** (1 / 3)) * duration);
}
