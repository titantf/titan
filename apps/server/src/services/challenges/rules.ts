// Pure business rules of the challenges hub (ported from load_challenges.php,
// accept_challenge.php, disable_challenge.php and challenges.php).

import type { SetBucket } from "@hype/contracts/challenges";
import { plainText } from "@hype/contracts/colour-codes";
import type { UserChallengeStatus } from "@hype/db";
import { nextUtcWeekday, WEEKDAY } from "@hype/db/lib/utc-week";

/** Item ids whose plural takes no trailing "s" (legacy special case). */
const NO_PLURAL_ITEM_IDS = new Set([2302, 3226]);

/** Legacy item names may contain #RRGGBB colour codes and doubled quotes. */
export const cleanItemText = (text: string): string => plainText(text).trim();

/** Legacy text columns stored "\n" escaped. */
export const unescapeNewlines = (text: string): string =>
	text.replaceAll("\\n", "\n");

/**
 * Reward tooltip label: "25,000 Legendary Name Tags" — quantity when > 1,
 * quality unless the item is a Display, and a plural "s" except for items
 * 2302 / 3226 or names already ending in "s".
 */
export function rewardLabel(input: {
	legacyItemId?: number | null;
	name: string;
	quality: string;
	quantity: number;
	type: string;
}): string {
	const parts: string[] = [];
	if (input.quantity > 1) {
		parts.push(input.quantity.toLocaleString("en-US"));
	}
	if (input.type !== "Display") {
		parts.push(input.quality);
	}
	let name = cleanItemText(input.name);
	if (
		input.quantity > 1 &&
		!NO_PLURAL_ITEM_IDS.has(Number(input.legacyItemId)) &&
		!name.endsWith("s")
	) {
		name = `${name}s`;
	}
	parts.push(name);
	return parts.join(" ");
}

/**
 * Set bonus row. Shown when the set has rewards and the requirement is > -1
 * and != 1 (legacy quirk: 1 hides it). Requirement 0 or == N → "ALL N".
 */
export function setBonus(
	rewardRequirement: number,
	rewardCount: number,
	challengeCount: number,
	completedCount: number
): { completed: number; label: string; target: number } | null {
	if (!(rewardCount > 0 && rewardRequirement > -1 && rewardRequirement !== 1)) {
		return null;
	}
	const all = rewardRequirement === 0 || rewardRequirement === challengeCount;
	return {
		completed: completedCount,
		label: all ? `ALL ${challengeCount}` : `any ${rewardRequirement}`,
		target: rewardRequirement === 0 ? challengeCount : rewardRequirement,
	};
}

/** "1 month of Titan Plus", "1 year of Titan Plus", "18 months of Titan Plus". */
export function plusMonthsLabel(months: number): string {
	if (months > 0 && months % 12 === 0) {
		const years = months / 12;
		return `${years === 1 ? "1 year" : `${years} years`} of Titan+`;
	}
	return `${months === 1 ? "1 month" : `${months} months`} of Titan+`;
}

/** Progress percentage; 0 when the target is 0 (legacy divided by zero). */
export const percent = (progress: number, target: number): number =>
	target > 0 ? Math.min(100, (progress / target) * 100) : 0;

export interface SetWindow {
	enabled: boolean;
	expiresAt?: Date | null;
	/** Absent or null on 65 sets of the legacy import (no unlock date). */
	unlockAt?: Date | null;
}

/**
 * When a set or challenge unlocks, in epoch ms. Legacy rows without an
 * unlock date never unlock (+Infinity): the hub query (`unlockAt: { $lte }`)
 * already skipped them, and every check agrees with it.
 */
export const unlockTime = (unlockAt: Date | null | undefined): number =>
	unlockAt instanceof Date && !Number.isNaN(unlockAt.getTime())
		? unlockAt.getTime()
		: Number.POSITIVE_INFINITY;

export const isUnlocked = (set: SetWindow, now: Date): boolean =>
	set.enabled && unlockTime(set.unlockAt) <= now.getTime();

export const isExpired = (set: Pick<SetWindow, "expiresAt">, now: Date) =>
	set.expiresAt !== null &&
	set.expiresAt !== undefined &&
	now.getTime() >= set.expiresAt.getTime();

/** Visible in the Available/Active tabs: enabled, unlocked and not expired. */
export type { SetBucket } from "@hype/contracts/challenges";

export const isLive = (set: SetWindow, now: Date): boolean =>
	isUnlocked(set, now) && !isExpired(set, now);

/**
 * Which hub tabs a set appears in for a user, given the user's rows for the
 * set (load_challenges.php):
 * - available: no rows, live, no event code;
 * - active: has active rows, live, not all rows completed;
 * - disabled: has disabled rows, not all rows completed;
 * - completed: has rows and all are completed;
 * - expired: has active rows and the set expired.
 */
export function setBuckets(
	set: SetWindow & { code: string },
	statuses: readonly UserChallengeStatus[],
	now: Date
): SetBucket[] {
	const buckets: SetBucket[] = [];
	const live = isLive(set, now);
	if (statuses.length === 0) {
		if (live && set.code === "") {
			buckets.push("available");
		}
		return buckets;
	}
	const completed = statuses.filter((s) => s === "completed").length;
	const allCompleted = completed === statuses.length;
	if (allCompleted) {
		buckets.push("completed");
		return buckets;
	}
	const hasActive = statuses.includes("active");
	if (hasActive && live) {
		buckets.push("active");
	}
	if (statuses.includes("disabled")) {
		buckets.push("disabled");
	}
	if (hasActive && isExpired(set, now)) {
		buckets.push("expired");
	}
	return buckets;
}

/**
 * The next Wednesday 00:00 UTC after today's UTC day, at least a day away
 * (end of the community challenge week). See `nextUtcWeekday`.
 */
export function nextWednesday(now: Date): Date {
	return nextUtcWeekday(now, WEEKDAY.wednesday);
}

/** Event codes are matched without spaces, case-insensitively (MySQL *_ci). */
export const normalizeEventCode = (code: string): string =>
	code.replace(/\s+/g, "").toUpperCase();
