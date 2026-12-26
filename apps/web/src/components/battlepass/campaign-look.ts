/**
 * Pure helpers for a campaign battle pass (/battlepass/[slug]): which reward
 * a tier leads with, which tiers get a wide stub, what state a tier is in
 * for the signed-in player, where the page opens and the words for each
 * tier. No React, no DOM; tested in campaign-look.test.ts.
 */

import { plainText } from "@hype/contracts/colour-codes";
import { ITEM_QUALITIES, normalizeQuality } from "@hype/contracts/items";
import type {
	BattlepassLevel,
	BattlepassProgressView,
	CampaignSummary,
	RewardItem,
} from "@/components/progression/types";
import { formatCountdown } from "./pass-look";

/** Rarity rank, Common 0 up to Titanium; unknown counts as Common. */
export function qualityRank(quality: string | null | undefined): number {
	const known = normalizeQuality(quality);
	return known ? ITEM_QUALITIES.indexOf(known) : 0;
}

const LEGENDARY = ITEM_QUALITIES.indexOf("Legendary");

/** The reward a tier leads with: its rarest item, the first one on a tie. */
export function headline(items: readonly RewardItem[]): RewardItem | null {
	let best: RewardItem | null = null;
	for (const item of items) {
		if (!best || qualityRank(item.quality) > qualityRank(best.quality)) {
			best = item;
		}
	}
	return best;
}

/** A tier that gets a wide stub: Legendary or rarer at its head, or the last. */
export function isBigTier(level: BattlepassLevel, maxLevel: number): boolean {
	if (level.level === maxLevel) {
		return true;
	}
	const top = headline(level.items);
	return top !== null && qualityRank(top.quality) >= LEGENDARY;
}

export type TierState =
	/** Reached: its rewards were paid out when the tier was reached. */
	| "earned"
	/** The next tier to reach. */
	| "next"
	/** Further on. */
	| "ahead"
	/** Signed out: no progress to compare with. */
	| "open";

/** A tier's state for a player at tier `reached` (null when signed out). */
export function tierState(level: number, reached: number | null): TierState {
	if (reached === null) {
		return "open";
	}
	if (level <= reached) {
		return "earned";
	}
	return level === reached + 1 ? "next" : "ahead";
}

/**
 * The tier the page opens on: the next one to reach, else (signed out or
 * finished) the last tier, where the pass keeps its best rewards. Falls back
 * to the nearest tier shown when a search hides that one.
 */
export function openingTier(
	levels: readonly BattlepassLevel[],
	reached: number | null,
	maxLevel: number
): number | null {
	if (levels.length === 0) {
		return null;
	}
	const want = reached !== null && reached < maxLevel ? reached + 1 : maxLevel;
	let best = levels[0]?.level ?? null;
	for (const l of levels) {
		if (best === null || Math.abs(l.level - want) < Math.abs(best - want)) {
			best = l.level;
		}
	}
	return best;
}

/** Share of the pass reached, 0 to 100. */
export function passProgress(reached: number, maxLevel: number): number {
	if (!(maxLevel > 0)) {
		return 0;
	}
	return Math.min(100, Math.max(0, (reached / maxLevel) * 100));
}

/**
 * The tiers reached with the part of the next one its XP makes, for the bar:
 * tier 2 with 40 of 100 XP is 2.4.
 */
export const tiersWithXp = (
	reached: number,
	{ xp, xpPerLevel }: Pick<BattlepassProgressView, "xp" | "xpPerLevel">
): number =>
	xpPerLevel > 0 ? reached + Math.min(1, xp / xpPerLevel) : reached;

/** Every reward on the pass. */
export const countRewards = (levels: readonly BattlepassLevel[]): number =>
	levels.reduce((n, l) => n + l.items.length, 0);

/**
 * The rarest rewards of a pass, one per name and quality (a season's pass
 * is 50 times "Chest"), rarest first and earliest tier first on a tie. For the poster cards on /battlepass.
 */
export function topRewards(
	levels: readonly BattlepassLevel[],
	count: number
): RewardItem[] {
	const seen = new Set<string>();
	const all: { item: RewardItem; level: number }[] = [];
	for (const l of levels) {
		for (const item of l.items) {
			const reward = `${item.quality} ${item.name}`;
			if (!seen.has(reward)) {
				seen.add(reward);
				all.push({ item, level: l.level });
			}
		}
	}
	return all
		.sort(
			(a, b) =>
				qualityRank(b.item.quality) - qualityRank(a.item.quality) ||
				b.level - a.level
		)
		.slice(0, count)
		.map((x) => x.item);
}

const SHORT_DATE = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
	year: "numeric",
});

/** "30 Oct 2018" */
export function shortDate(iso: string): string {
	const d = new Date(iso);
	return Number.isNaN(d.getTime()) ? "" : SHORT_DATE.format(d);
}

/** "Ends in 12d 4h", "Starts 1 Jan 2027" or "Ended 30 Oct 2018". */
export function passWhen(
	campaign: Pick<CampaignSummary, "startsAt" | "endsAt">,
	now = Date.now()
): string {
	if (new Date(campaign.startsAt).getTime() > now) {
		return `Starts ${shortDate(campaign.startsAt)}`;
	}
	const left = formatCountdown(campaign.endsAt, now);
	return left ? `Ends in ${left}` : `Ended ${shortDate(campaign.endsAt)}`;
}

const STATE_WORDS: Record<TierState, string> = {
	ahead: "not reached",
	earned: "earned",
	next: "your next tier",
	open: "",
};

/** What a screen reader hears for a tier: "Tier 5, earned, 3 rewards: …". */
export function tierWords(level: BattlepassLevel, state: TierState): string {
	const top = headline(level.items);
	const parts = [`Tier ${level.level}`];
	if (STATE_WORDS[state]) {
		parts.push(STATE_WORDS[state]);
	}
	const n = level.items.length;
	parts.push(
		top
			? `${n} ${n === 1 ? "reward" : "rewards"}, led by ${top.quality} ${plainText(top.name)}`
			: "no rewards"
	);
	return parts.join(", ");
}
