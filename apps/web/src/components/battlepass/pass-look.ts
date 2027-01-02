import { plainText } from "@hype/contracts/colour-codes";
/**
 * Pure helpers for the battle pass visuals: progress, reward states, the
 * countdown, milestones and the words a screen reader hears for a tier.
 * No React, no DOM; tested in battlepass.test.ts.
 */

import { compactNumber } from "@hype/contracts/number-format";
import type { StepState } from "@hype/contracts/steps";
import type { PassData, PassReward, PassTier } from "./types";

/** Tiers in a season's pass. */
export const PASS_TIERS = 50;

/** Every tenth tier is a milestone; tier 50 holds the season badge. */
export function isMilestone(tier: number): boolean {
	return (
		Number.isInteger(tier) && tier > 0 && tier <= PASS_TIERS && tier % 10 === 0
	);
}

const clamp = (n: number, lo: number, hi: number) =>
	Math.min(hi, Math.max(lo, Number.isFinite(n) ? n : lo));

/** True once the last tier is reached. */
export function isComplete(pass: Pick<PassData, "tier">): boolean {
	return pass.tier >= PASS_TIERS;
}

/** How far into the current tier, 0 to 100. A finished pass is 100. */
export function tierProgress(
	pass: Pick<PassData, "tier" | "xpIntoTier" | "xpPerTier">
): number {
	if (isComplete(pass)) {
		return 100;
	}
	if (!(pass.xpPerTier > 0)) {
		return 0;
	}
	return clamp((pass.xpIntoTier / pass.xpPerTier) * 100, 0, 100);
}

/** XP still needed for the next tier; 0 on a finished pass. */
export function xpToNext(
	pass: Pick<PassData, "tier" | "xpIntoTier" | "xpPerTier">
): number {
	if (isComplete(pass)) {
		return 0;
	}
	return Math.max(0, Math.ceil(pass.xpPerTier - pass.xpIntoTier));
}

export interface TierStep {
	/** How full the line from the tier before is, and the one to the next. */
	after: number | null;
	before: number | null;
	/** The tier the player is on. */
	reached: boolean;
	share: number;
	state: StepState;
}

/**
 * Tier `tier` of `max` on the timeline of a pass, for a player on tier `at`
 * (null signed out) with `share` (0 to 1) of the way to the next one. Before
 * the first tier that one is being worked on. An `idle` pass (over, or still
 * to come) has nothing under way.
 */
export function tierStep(
	tier: number,
	at: number | null,
	max: number,
	share: number,
	idle = false
): TierStep {
	const here = at ?? 0;
	const way = idle ? 0 : clamp(share, 0, 1);
	const line = (from: number) => {
		if (from < here) {
			return 1;
		}
		return from === here ? way : 0;
	};
	const first = here === 0 && tier === 1 && at !== null && !idle;
	const reached = tier === here && here < max && !idle;
	let state: StepState = tier <= here ? "done" : "next";
	if (first || reached) {
		state = "current";
	}
	return {
		after: tier >= max ? null : line(tier),
		before: tier <= 1 ? null : line(tier - 1),
		reached,
		share: way,
		state,
	};
}

/** "320 / 500 XP", beside the tier being worked on. */
export const xpWords = (have: number, need: number): string =>
	`${formatNumber(have)} / ${formatNumber(need)} XP`;

export type RewardState =
	/** No reward on this lane at this tier. */
	| "empty"
	/** Not reached yet. */
	| "upcoming"
	/** On the tier to reach next. */
	| "next"
	/** Not reached, and the pass is over. */
	| "missed"
	/** Reached, being paid out. */
	| "claimable"
	/** Reached and paid. */
	| "claimed"
	/** A premium reward without premium. */
	| "locked";

/**
 * The word on a reward card for each state. One short word: a card is about 80
 * pixels wide on a phone. The card's label for screen readers uses it too.
 */
export const REWARD_MARK: Record<RewardState, string> = {
	claimable: "New",
	claimed: "Earned",
	empty: "",
	locked: "Premium",
	missed: "Missed",
	next: "Next",
	upcoming: "Locked",
};

export type PassLane = "free" | "premium";

/** The state of one reward on the track. */
export function rewardState(
	pass: Pick<PassData, "tier" | "premium">,
	row: PassTier,
	lane: PassLane
): RewardState {
	const reward = lane === "free" ? row.free : row.premium;
	if (!reward) {
		return "empty";
	}
	if (lane === "premium" && !pass.premium) {
		return "locked";
	}
	if (row.tier > pass.tier) {
		return "upcoming";
	}
	const claimed = lane === "free" ? row.claimedFree : row.claimedPremium;
	return claimed ? "claimed" : "claimable";
}

/** Tiers reached with a reward not yet paid out. */
export function claimableTiers(pass: PassData): number[] {
	return pass.tiers
		.filter(
			(row) =>
				rewardState(pass, row, "free") === "claimable" ||
				rewardState(pass, row, "premium") === "claimable"
		)
		.map((row) => row.tier);
}

/** Premium rewards locked right now (all tiers), by tier. */
export function lockedTiers(pass: PassData): number[] {
	return pass.tiers
		.filter((row) => rewardState(pass, row, "premium") === "locked")
		.map((row) => row.tier);
}

/**
 * Tiers whose premium reward pays out the moment premium is bought: those
 * already reached. Buying late unlocks every one of them.
 */
export function unlocksOnPurchase(pass: PassData): number[] {
	if (pass.premium) {
		return [];
	}
	return pass.tiers
		.filter((row) => row.premium && row.tier <= pass.tier)
		.map((row) => row.tier);
}

/**
 * The delay for each tile in the unlock ripple: a steady step along the
 * track, squeezed so the whole run stays near a second.
 */
export function rippleDelays(count: number, totalMs = 1000): number[] {
	if (count <= 0) {
		return [];
	}
	const step = Math.min(55, totalMs / count);
	return Array.from({ length: count }, (_, i) => Math.round(i * step));
}

/** "12d 4h", "5h 20m" or "3m" until `iso`; null once it has passed. */
export function formatCountdown(iso: string, now = Date.now()): string | null {
	const ms = new Date(iso).getTime() - now;
	if (!Number.isFinite(ms) || ms <= 0) {
		return null;
	}
	const minutes = Math.floor(ms / 60_000);
	const days = Math.floor(minutes / 1440);
	const hours = Math.floor((minutes % 1440) / 60);
	if (days > 0) {
		return `${days}d ${hours}h`;
	}
	if (hours > 0) {
		return `${hours}h ${minutes % 60}m`;
	}
	return `${Math.max(1, minutes)}m`;
}

/** 9,999, then 12.4K, 130M (the site-wide rule). */
export const formatNumber = (n: number): string =>
	compactNumber(Math.floor(Number.isFinite(n) ? n : 0));

/**
 * What a currency reward's card shows large, and its unit under it: "500"
 * over "Credits". Null for the rest, which show their name.
 */
export function rewardAmount(
	reward: Pick<PassReward, "amount" | "kind">
): { unit: string; value: string } | null {
	const { amount, kind } = reward;
	if (!amount || amount <= 0) {
		return null;
	}
	if (kind === "credits") {
		return { unit: "Credits", value: formatNumber(amount) };
	}
	return kind === "xpBoost" ? { unit: "XP boost", value: `+${amount}%` } : null;
}

/** The words for one reward state, for labels. */
const STATE_WORDS: Record<RewardState, string> = {
	claimable: "unlocked",
	claimed: "claimed",
	empty: "",
	locked: "locked",
	missed: "missed",
	next: "",
	upcoming: "",
};

function rewardWords(
	lane: PassLane,
	reward: PassReward | null,
	state: RewardState
): string {
	if (!reward) {
		return `no ${lane} reward`;
	}
	const word = STATE_WORDS[state];
	return `${lane} reward ${plainText(reward.name)}${word ? `, ${word}` : ""}`;
}

/**
 * What a screen reader hears for a tier: "Tier 17 of 50, done, you are here,
 * free reward 500 credits, claimed, premium reward Party Hat, locked".
 */
export function tierLabel(
	pass: Pick<PassData, "tier" | "premium">,
	row: PassTier
): string {
	const parts = [
		`Tier ${row.tier} of ${PASS_TIERS}`,
		row.tier <= pass.tier ? "done" : "not reached",
	];
	if (row.tier === pass.tier) {
		parts.push("you are here");
	}
	if (isMilestone(row.tier)) {
		parts.push("milestone");
	}
	parts.push(rewardWords("free", row.free, rewardState(pass, row, "free")));
	parts.push(
		rewardWords("premium", row.premium, rewardState(pass, row, "premium"))
	);
	return parts.join(", ");
}
