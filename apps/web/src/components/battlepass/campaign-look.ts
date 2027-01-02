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
import { formatCountdown, REWARD_MARK, type RewardState } from "./pass-look";

/** Rarity rank, Common 0 up to Titanium; unknown counts as Common. */
export function qualityRank(quality: string | null | undefined): number {
	const known = normalizeQuality(quality);
	return known ? ITEM_QUALITIES.indexOf(known) : 0;
}

/** The kinds of reward whose picture already says what they are. */
const PICTURED_KIND = /^(?:Battle Cry|Dispenser Music|Name Tag|REM): (?=\S)/;

/**
 * The name on a tier's small card, which has room for two short lines: "Name
 * Tag: Vicious" is "Vicious" there. The panel says the whole name.
 */
export function cardName(name: string): string {
	return name.replace(PICTURED_KIND, "");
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
	/** Not reached, and the pass has ended: it can no longer be earned. */
	| "missed"
	/** The pass has not started: nothing can be earned yet. */
	| "waiting"
	/** Signed out: no progress to compare with. */
	| "open";

/**
 * A tier's state for a player at tier `reached` (null when signed out). Once
 * the pass has `ended` there is no next tier: what was not reached is missed.
 * Before it has `started` every tier waits.
 */
export function tierState(
	level: number,
	reached: number | null,
	ended = false,
	started = true
): TierState {
	if (reached === null) {
		return "open";
	}
	if (level <= reached) {
		return "earned";
	}
	if (ended) {
		return "missed";
	}
	if (!started) {
		return "waiting";
	}
	return level === reached + 1 ? "next" : "ahead";
}

/** The reward card's state for each tier's; signed out, a card is plain. */
const CARD_STATE: Record<TierState, RewardState | undefined> = {
	ahead: "upcoming",
	earned: "claimed",
	missed: "missed",
	next: "next",
	open: undefined,
	waiting: "upcoming",
};

export const cardState = (state: TierState): RewardState | undefined =>
	CARD_STATE[state];

/**
 * What a screen reader hears for one reward on the track, with the word its
 * card shows: "Tier 5: Epic Party Hat, locked".
 */
export function rewardWords(
	level: number,
	item: Pick<RewardItem, "name" | "quality">,
	state: TierState
): string {
	const card = cardState(state);
	const mark = card ? `, ${REWARD_MARK[card].toLowerCase()}` : "";
	return `Tier ${level}: ${item.quality} ${plainText(item.name)}${mark}`;
}

/**
 * The tier the page opens on: the next one to reach, else (signed out or
 * finished) the last tier, where the pass keeps its best rewards. A pass that
 * has `ended` opens on the tier the player finished on, if they reached one.
 * Falls back to the nearest tier shown when a search hides that one.
 */
export function openingTier(
	levels: readonly BattlepassLevel[],
	reached: number | null,
	maxLevel: number,
	ended = false
): number | null {
	if (levels.length === 0) {
		return null;
	}
	let want = maxLevel;
	if (reached !== null && reached < maxLevel) {
		want = ended ? reached || maxLevel : reached + 1;
	}
	let best = levels[0]?.level ?? null;
	for (const l of levels) {
		if (best === null || Math.abs(l.level - want) < Math.abs(best - want)) {
			best = l.level;
		}
	}
	return best;
}

/**
 * The XP on the way to the next tier, or null when none counts: signed out, all
 * tiers reached, or the pass is over or still to come.
 */
export const xpOnWay = (
	campaign: Pick<CampaignSummary, "ended" | "startsAt">,
	progress: BattlepassProgressView | null,
	maxLevel: number,
	now = Date.now()
): { have: number; need: number } | null =>
	progress &&
	progress.level < maxLevel &&
	progress.xpPerLevel > 0 &&
	!campaign.ended &&
	hasStarted(campaign, now)
		? { have: progress.xp, need: progress.xpPerLevel }
		: null;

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

/** False while the pass is still to come. No start date counts as begun. */
export const hasStarted = (
	campaign: Pick<CampaignSummary, "startsAt">,
	now = Date.now()
): boolean => !(new Date(campaign.startsAt).getTime() > now);

/** "Ends in 12d 4h", "Starts 1 Jan 2027" or "Ended 30 Oct 2018". */
export function passWhen(
	campaign: Pick<CampaignSummary, "startsAt" | "endsAt">,
	now = Date.now()
): string {
	if (!hasStarted(campaign, now)) {
		return `Starts ${shortDate(campaign.startsAt)}`;
	}
	const left = formatCountdown(campaign.endsAt, now);
	return left ? `Ends in ${left}` : `Ended ${shortDate(campaign.endsAt)}`;
}

const STATE_WORDS: Record<TierState, string> = {
	ahead: "not reached",
	earned: "done",
	missed: "not reached, the pass has ended",
	next: "your next tier",
	open: "",
	waiting: "the pass has not started",
};

/** What a screen reader hears for a tier: "Tier 5 of 50, done, 3 rewards…". */
export function tierWords(
	level: BattlepassLevel,
	state: TierState,
	maxLevel: number,
	here = false
): string {
	const top = headline(level.items);
	const parts = [`Tier ${level.level} of ${maxLevel}`];
	if (STATE_WORDS[state]) {
		parts.push(STATE_WORDS[state]);
	}
	if (here) {
		parts.push("you are here");
	}
	const n = level.items.length;
	parts.push(
		top
			? `${n} ${n === 1 ? "reward" : "rewards"}, led by ${top.quality} ${plainText(top.name)}`
			: "no rewards"
	);
	return parts.join(", ");
}
