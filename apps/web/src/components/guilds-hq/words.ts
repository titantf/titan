// The words of the guild pages: short, plain, and built from the data.

import { GUILD_RANK_LABELS } from "@hype/contracts/guilds-limits";
import { DAY_MS, weekNumber, weekStart } from "@hype/contracts/guilds-week";

import { formatCompact, formatNumber } from "@/lib/format";

import type { ContractMetric, ContractTerms, GuildRank, Medal } from "./types";

export const MEDAL_NAMES: Record<Medal, string> = {
	bronze: "Bronze",
	gold: "Gold",
	silver: "Silver",
};

/** The shared rank words (#1298): Guildmaster, Officer, Member. */
export const RANK_NAMES: Readonly<Record<GuildRank, string>> =
	GUILD_RANK_LABELS;

const SENTENCES: Record<ContractMetric, (goal: string) => string> = {
	damage: (goal) => `Deal ${goal} damage`,
	dodgeball: (goal) => `Win ${goal} dodgeball rounds`,
	healing: (goal) => `Heal ${goal} health as Medic`,
	"hours-together": (goal) => `Play ${goal} hours with a guild mate`,
	payload: (goal) => `Push the cart ${goal} units`,
	"rounds-played": (goal) => `Play ${goal} rounds`,
	"rounds-won": (goal) => `Win ${goal} rounds`,
};

/** "Win 300 rounds": what the whole guild has to do for silver. */
export const contractSentence = (
	t: Pick<ContractTerms, "goal" | "metric">
): string => SENTENCES[t.metric](formatNumber(t.goal));

/** Amounts on a bar: full under 10,000, compact above ("1.5M"). */
export const amount = (value: number): string =>
	value >= 10_000 ? formatCompact(value) : formatNumber(value);

const ORDINALS = new Intl.PluralRules("en-US", { type: "ordinal" });
const SUFFIX: Record<string, string> = {
	few: "rd",
	one: "st",
	other: "th",
	two: "nd",
};

/** 1 → "1st", 22 → "22nd", 13 → "13th". */
export const ordinal = (n: number): string =>
	`${formatNumber(n)}${SUFFIX[ORDINALS.select(n)] ?? "th"}`;

/**
 * How long ago, from the answer's own clock (not the browser's): "now",
 * "12 min ago", "3 h ago", "2 d ago".
 */
export function ago(at: string, now: string): string {
	const minutes = Math.floor(
		(new Date(now).getTime() - new Date(at).getTime()) / 60_000
	);
	if (minutes < 1) {
		return "now";
	}
	if (minutes < 60) {
		return `${minutes} min ago`;
	}
	if (minutes < 1440) {
		return `${Math.floor(minutes / 60)} h ago`;
	}
	return `${Math.floor(minutes / 1440)} d ago`;
}

/**
 * "You lead by 1,650", "Behind by 400", "Level". With a `tag` the reader is not
 * in the guild: "OWL leads by 1,650", "OWL is behind by 400".
 */
export function leadLine(ours: number, theirs: number, tag?: string): string {
	if (ours === theirs) {
		return "Level";
	}
	return ours > theirs
		? `${tag ? `${tag} leads` : "You lead"} by ${formatNumber(ours - theirs)}`
		: `${tag ? `${tag} is behind` : "Behind"} by ${formatNumber(theirs - ours)}`;
}

/** "Week 47 · 2026", as a trophy is engraved. The year is its Thursday's (ISO). */
export function engravedWeek(ms: number): string {
	const year = new Date(weekStart(ms) + 3 * DAY_MS).getUTCFullYear();
	return `Week ${weekNumber(ms)} · ${year}`;
}
