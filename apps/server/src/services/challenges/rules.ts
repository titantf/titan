// Pure business rules of the challenges hub (ported from load_challenges.php,
// accept_challenge.php, disable_challenge.php and challenges.php).

import type { SetBucket } from "@hype/contracts/challenges";
import { plainText } from "@hype/contracts/colour-codes";
import { pluralName } from "@hype/contracts/plural";
import type { UserChallengeStatus } from "@hype/db";
import { nextUtcWeekday, WEEKDAY } from "@hype/db/lib/utc-week";

/** Item ids whose name never becomes plural: XP and battle pass XP (legacy). */
const NO_PLURAL_ITEM_IDS = new Set([2302, 3226]);

/** Legacy item names may contain #RRGGBB colour codes and doubled quotes. */
export const cleanItemText = (text: string): string => plainText(text).trim();

/** Legacy text columns stored "\n" escaped. */
export const unescapeNewlines = (text: string): string =>
	text.replaceAll("\\n", "\n");

interface RewardInput {
	legacyItemId?: number | null;
	name: string;
	quality: string;
	quantity: number;
	type: string;
}

/**
 * A reward without its number: "Epic Mystery Box", or "Epic Mystery Boxes"
 * when the quantity is > 1. No quality for a Display item, or for one whose
 * name starts with it already ("Common Pet Egg").
 */
export function rewardName(input: RewardInput): string {
	const name = cleanItemText(input.name);
	const many =
		input.quantity > 1 && !NO_PLURAL_ITEM_IDS.has(Number(input.legacyItemId));
	const shown = many ? pluralName(name) : name;
	const quality = `${input.quality} `;
	const named = shown.toLowerCase().startsWith(quality.toLowerCase());
	return input.type === "Display" || named ? shown : quality + shown;
}

/** Reward label: "25,000 Legendary Name Tags", the quantity when it is > 1. */
export function rewardLabel(input: RewardInput): string {
	const name = rewardName(input);
	return input.quantity > 1
		? `${input.quantity.toLocaleString("en-US")} ${name}`
		: name;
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

/** How many finished steps the pack bonus takes; below 0: it has none. */
export const bonusNeed = (requirement: number, steps: number): number =>
	requirement === 0 ? steps : requirement;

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
	/** None of its steps can be played any more (./campaign-steps.ts). */
	ended?: boolean;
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

export const isExpired = (
	set: Pick<SetWindow, "ended" | "expiresAt">,
	now: Date
): boolean =>
	set.ended === true ||
	(set.expiresAt !== null &&
		set.expiresAt !== undefined &&
		now.getTime() >= set.expiresAt.getTime());

/** Visible in the Available/Active tabs: enabled, unlocked and not expired. */
export type { SetBucket } from "@hype/contracts/challenges";

export const isLive = (set: SetWindow, now: Date): boolean =>
	isUnlocked(set, now) && !isExpired(set, now);

/** What makes a set an event set. */
export interface EventLink {
	code?: string | null;
	/** The event it is the campaign of (#1495). */
	eventId?: unknown;
	/** The tournament it is a round of (#108). */
	tournamentId?: unknown;
}

/**
 * An event set: players start it by redeeming its event code, or the campaign
 * of an event by joining the event's server. A round of a tournament is one
 * too: only the players in the round get it (services/tournaments).
 */
export const isEventSet = (set: EventLink): boolean =>
	(set.code ?? "") !== "" || Boolean(set.eventId) || Boolean(set.tournamentId);

/** What a pack costs, and until when. */
export interface GemGate {
	/** From then on it is free for everyone. */
	freeAt?: Date | null;
	/** Gems to unlock it. 0 or absent: free. */
	gemPrice?: number | null;
}

/**
 * A pack players still unlock with gems (#190, #751). It is live all along:
 * it counts for the players who have its challenges, and nobody else gets
 * them for free before `freeAt`.
 */
export const needsGems = (set: GemGate, now: Date): boolean =>
	(set.gemPrice ?? 0) > 0 && !(set.freeAt && set.freeAt <= now);

/** Whether a set is for new players only (#2089, ./first-steps.ts). */
export interface PlayerGate {
	newPlayersOnly?: boolean | null;
}

/**
 * A set that starts on its own for every player (#644): enabled, past its
 * unlock time, not expired, not an event set, not one to unlock with gems and
 * not one for new players only. No player or staff action: the
 * `challenges-auto-start` job gives players its challenges.
 */
export const startsOnItsOwn = (
	set: SetWindow & EventLink & GemGate & PlayerGate,
	now: Date
) =>
	isLive(set, now) &&
	!isEventSet(set) &&
	!needsGems(set, now) &&
	!set.newPlayersOnly;

/**
 * The step for the next day (#2089): how long after the start, and when it
 * opens while that is still to come.
 */
export function opensView(
	opensAfterHours: number | null | undefined,
	receivedAt: Date | null | undefined,
	now: Date
): { opensAfterHours?: number; opensAt?: string } {
	if (!opensAfterHours) {
		return {};
	}
	const at = stepOpensAt(opensAfterHours, receivedAt);
	return {
		opensAfterHours,
		...(at > now.getTime() && { opensAt: new Date(at).toISOString() }),
	};
}

/** The order of a pack's steps: their place, else their name (legacy BIN). */
export function comparePosition(
	a: { name: string; position?: number | null },
	b: { name: string; position?: number | null }
): number {
	const place = (a.position ?? 0) - (b.position ?? 0);
	return place || (a.name < b.name ? -1 : Number(a.name > b.name));
}

/**
 * When a step opens for a player who got the pack at `receivedAt`, in epoch
 * ms: "play again tomorrow" (#2089). 0: it counts at once.
 */
export const stepOpensAt = (
	opensAfterHours: number | null | undefined,
	receivedAt: Date | null | undefined
): number =>
	opensAfterHours && receivedAt
		? receivedAt.getTime() + opensAfterHours * 3_600_000
		: 0;

export interface GameSlot extends EventLink {
	expiresAt?: Date | null;
	pinned: boolean;
	unlockAt?: Date | null;
}

/**
 * Which of a player's challenges the game keeps when there are more than it
 * holds (60): pinned first, then event sets, then the sets that end soonest
 * (no end date last), then the newest sets. Without that last step a new week
 * loses its place to years-old sets that never end. 0 when neither comes first.
 */
export function gamePriority(a: GameSlot, b: GameSlot): number {
	if (a.pinned !== b.pinned) {
		return a.pinned ? -1 : 1;
	}
	if (isEventSet(a) !== isEventSet(b)) {
		return isEventSet(a) ? -1 : 1;
	}
	const endA = a.expiresAt?.getTime() ?? Number.POSITIVE_INFINITY;
	const endB = b.expiresAt?.getTime() ?? Number.POSITIVE_INFINITY;
	if (endA !== endB) {
		return endA < endB ? -1 : 1;
	}
	const startA = a.unlockAt?.getTime() ?? 0;
	const startB = b.unlockAt?.getTime() ?? 0;
	return Math.sign(startB - startA);
}

/**
 * Which hub tabs a set appears in for a user, given the user's rows for the
 * set (load_challenges.php):
 * - available: no rows, live, not an event set (`needsGems` ones too) and
 *   not for new players only;
 * - active: has active rows, live, not all rows completed;
 * - disabled: has disabled rows, not all rows completed;
 * - completed: has rows and all are completed. A live set with challenges the
 *   player has no row for yet (`total`) is still active: the rows come when
 *   they next join a server (auto-start.ts);
 * - expired: has active rows and the set expired.
 */
export function setBuckets(
	set: SetWindow & EventLink & PlayerGate,
	statuses: readonly UserChallengeStatus[],
	now: Date,
	total = statuses.length
): SetBucket[] {
	const buckets: SetBucket[] = [];
	const live = isLive(set, now);
	if (statuses.length === 0) {
		if (live && !isEventSet(set) && !set.newPlayersOnly) {
			buckets.push("available");
		}
		return buckets;
	}
	const completed = statuses.filter((s) => s === "completed").length;
	const allCompleted = completed === statuses.length;
	if (allCompleted) {
		buckets.push(live && statuses.length < total ? "active" : "completed");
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
