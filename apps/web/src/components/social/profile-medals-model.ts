import type { PlayerMedals } from "@hype/contracts/medal-progress";
import { yearsBetween } from "@hype/contracts/medal-years";
import type { PlayerLevelsResponse } from "@hype/contracts/player-levels";
import type {
	PlayerSeasonsResponse,
	SeasonDto,
} from "@hype/contracts/progression";

import {
	type BadgeFamily,
	badgePlace,
	badgeSteps,
	nextWords,
	stepRange,
} from "@/components/badges/badge-window-model";
import {
	type Medal,
	type MedalFamily,
	type MedalGroup,
	type MedalSources,
	medalCollection,
} from "@/components/inventory/medals/medal-catalog";
import { bestSeason } from "@/components/inventory/medals/medal-seasons";
import { formatNumberFull } from "@/lib/format";

/*
 * The profile's Medals card (#769), pure: the same medal collection as
 * /inventory/medals, built from the reads any visitor may make, cut to the
 * medals earned, family by family. profile-medals-card.tsx draws it.
 */

/** The medals a shelf shows before "Show all". */
export const SHELF_SHOWN = 8;

/** One family's earned medals, the newest (highest) first. */
export interface MedalShelf {
	family: MedalFamily;
	/** Every medal of the family, earned or not, as the collection has it. */
	group: MedalGroup;
	medals: Medal[];
	title: string;
}

/** The collection's sources from a profile's public reads. */
export function profileMedalSources({
	levels,
	medals,
	now,
	seasonList,
	seasons,
}: {
	levels: PlayerLevelsResponse | null;
	medals: PlayerMedals | null;
	now: Date;
	seasonList: readonly SeasonDto[];
	seasons: PlayerSeasonsResponse | null;
}): MedalSources {
	const since = medals?.progress.memberSince
		? new Date(medals.progress.memberSince)
		: null;
	return {
		flair: medals?.flair ?? null,
		levels,
		progress: medals?.progress ?? null,
		seasonList,
		seasons,
		tierOnly: true,
		years: since ? yearsBetween(since, now) : null,
	};
}

/** A medal for a final season place: the collection lists those best first. */
const isPlace = (m: Medal) =>
	m.family === "season-rank" || m.id.startsWith("season-end-top");

/** A family's earned medals, the highest first. */
function bestFirst(group: MedalGroup): Medal[] {
	const earned = group.medals.filter((m) => m.earned);
	return [
		...earned.filter(isPlace),
		...earned.filter((m) => !isPlace(m)).reverse(),
	];
}

/** A card series badge levels up (#207): only its highest level is shown. */
function topCardLevels(highestFirst: Medal[]): Medal[] {
	const series = highestFirst.map((m) => m.id.slice(0, m.id.lastIndexOf("-")));
	return highestFirst.filter((_, i) => series.indexOf(series[i] ?? "") === i);
}

/**
 * Every family with a medal earned, in the collection's order. The rebirth
 * badges are left out: the Badges card shows the rebirths (#1430). So are the
 * donor medals of a player with a donor level: its badges say the same (#1664).
 */
export function earnedShelves(
	sources: MedalSources,
	hasDonorLevel = false
): MedalShelf[] {
	return medalCollection(sources)
		.filter(
			(g) => g.family !== "rebirth" && !(hasDonorLevel && g.family === "donor")
		)
		.map((g) => {
			const medals = bestFirst(g);
			return {
				family: g.family,
				group: g,
				medals: g.family === "card-set" ? topCardLevels(medals) : medals,
				title: g.title,
			};
		})
		.filter((s) => s.medals.length > 0);
}

/** A medal the player has, with the whole family it is one of. */
export interface EarnedMedal {
	group: MedalGroup;
	medal: Medal;
}

/**
 * Every medal earned, the rebirth badges too, family by family, the highest
 * first: what a player can feature in the header (#1430).
 */
export const earnedMedals = (sources: MedalSources): EarnedMedal[] =>
	medalCollection(sources).flatMap((group) =>
		bestFirst(group).map((medal) => ({ group, medal }))
	);

/**
 * The badge family (#773) of a medal, whose steps it is one of, or null for a
 * medal that is not a level. The badge window (#1430) shows the player's
 * level among the medals of such a family.
 */
export function windowFamily(family: MedalFamily): BadgeFamily | null {
	switch (family) {
		case "career":
		case "prestige":
			return "career";
		case "season":
			return "season";
		case "rebirth":
			return "rebirth";
		default:
			return null;
	}
}

/** One medal of a badge family in words (#1331). */
export interface MedalInspection {
	/** "38 levels to Assassin VII.", or the top step's words. */
	next: string;
	/** From the player's step to the next, 0 to 100; null at the top. */
	percent: number | null;
	/** The levels (or rebirths) it covers: "Levels 1,151 to 1,175". */
	range: string;
	/** Where the player stands: "career level 11,989", "4 rebirths". */
	standing: string;
	/** Its place in its family: "Tier VIII, 6 of 6", "Prestige, 25 of 25". */
	tier: string;
}

/** The family's group names, as a medal's tier line says them. */
const TIER_NAMES: Record<string, string> = {
	Rebirth: "Rebirth badge",
	Rims: "Season rim",
};

const fmt = formatNumberFull;

/** The profile's career level and rebirths, until the levels are read. */
interface Fallback {
	career: number;
	rebirths?: number | undefined;
}

/**
 * The player's value in a badge family, as the medals count it: the best
 * career level (rebirths keep the medals), the best season level of any
 * season, the rebirths. `career` and `rebirths` stand in until the levels
 * are read.
 */
export function medalFamilyValue(
	family: BadgeFamily,
	sources: MedalSources,
	fallback: Fallback
): number {
	const { levels } = sources;
	if (family === "career") {
		return Math.max(
			levels?.careerLifetime ?? 0,
			levels?.career ?? fallback.career
		);
	}
	if (family === "season") {
		return bestSeason(sources, new Map()).level;
	}
	return levels?.rebirths ?? fallback.rebirths ?? 0;
}

function standingWords(family: BadgeFamily, value: number): string {
	if (family === "career") {
		return `career level ${fmt(value)}`;
	}
	if (family === "season") {
		return `best season level ${fmt(value)}`;
	}
	return `${fmt(value)} ${value === 1 ? "rebirth" : "rebirths"}`;
}

/**
 * A career, prestige, season or rebirth medal in words: its tier, the levels
 * it covers and how far the player is from the family's next medal. Null for
 * a medal of no badge family.
 */
export function inspectMedal(
	medal: Medal,
	sources: MedalSources,
	fallback: Fallback
): MedalInspection | null {
	const family = windowFamily(medal.family);
	const steps = family ? badgeSteps(family) : [];
	const step = steps.find((s) => s.key === medal.model);
	if (!(family && step)) {
		return null;
	}
	const group = steps.filter((s) => s.group === step.group);
	const value = medalFamilyValue(family, sources, fallback);
	const place = badgePlace(family, value);
	const from = steps[place.current]?.from ?? 0;
	const to = place.next === -1 ? undefined : steps[place.next]?.from;
	const name = TIER_NAMES[step.group] ?? step.group;
	const spot = `${fmt(group.indexOf(step) + 1)} of ${fmt(group.length)}`;
	return {
		next: nextWords(family, place, fmt),
		percent: to === undefined ? null : stepPercent(value, from, to),
		range: stepRange(family, step, fmt),
		standing: standingWords(family, value),
		tier: `${name}, ${spot}`,
	};
}

/** How far `value` is from `from` to `to`, 0 to 100. */
function stepPercent(value: number, from: number, to: number): number {
	if (to <= from) {
		return 100;
	}
	const percent = ((value - from) / (to - from)) * 100;
	return Math.min(100, Math.max(0, percent));
}
