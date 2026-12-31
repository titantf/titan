import {
	LEGACY_BADGE_TITAN1,
	LEGACY_BADGE_TITAN2,
	LEGACY_BADGE_TITAN3,
} from "@hype/contracts/flair-legacy";
import { REBIRTH_BADGES } from "@hype/contracts/rebirth";

import {
	COLLECTOR_RANKS,
	GRADES,
	METALS,
	PRESTIGE_FROM,
	tierNumeral,
} from "@/components/progression/level-badge-model";
import type { SeasonLook } from "@/components/seasons/season-look";
import { formatNumberFull } from "@/lib/format";

import { familyGroups } from "./medal-families";
import {
	passGroup,
	seasonCardGroup,
	seasonEndGroup,
	seasonRankGroup,
} from "./medal-seasons";
import {
	group,
	type Medal,
	type MedalGroup,
	type MedalSources,
	NO_SEASON,
} from "./medal-types";

/*
 * The medal collection in the inventory (#769, #450): every badge and medal
 * titan gives, earned or not, from the reads the site already has. Each medal
 * names its 3D model by the model's own key (`extras.badge` in the GLB,
 * titan-450 SPEC.md), so the families map one to one onto the files:
 *
 *   career:<grade>:<tier>, prestige:<metal>:<stars>, season:<rim>:<stars>,
 *   pass:number, collector:<items|cards>:<rank>:<0|1>, rebirth:<n>,
 *   season-end:<kind>[:xmas], season-rank:<metal>[:xmas], legacy:<1|2|3>,
 *   and the families of medal-kit.ts (medal-families.ts)
 *
 * Pure: no React, no fetching. medal-collection.tsx draws it.
 */

export type {
	Medal,
	MedalArt,
	MedalFamily,
	MedalGroup,
	MedalSources,
} from "./medal-types";

/** The first career level of a grade in a tier (levelup.sp). */
export const gradeFrom = (grade: number, tier: number): number =>
	tier === 1 ? 1 + grade * 25 : 151 + (tier - 2) * 150 + grade * 25;

/** The first career level of a prestige step. */
export const prestigeFrom = (metal: number, stars: number): number =>
	PRESTIGE_FROM + (metal * 5 + stars - 1) * 100;

/** The first collector level of a rank (Rookie from level 1). */
export const collectorFrom = (rank: number): number =>
	rank === 0 ? 1 : rank * 5;

function careerGroups(best: number): MedalGroup[] {
	const career: Medal[] = [];
	for (let tier = 1; tier <= 8; tier += 1) {
		GRADES.forEach((grade, g) => {
			const from = gradeFrom(g, tier);
			const earned = best >= from;
			career.push({
				art: { kind: "level", level: "career", value: from },
				detail: earned ? `Reached at level ${formatNumberFull(from)}` : null,
				earned,
				family: "career",
				how: `Reach career level ${formatNumberFull(from)}.`,
				id: `career-${g}-${tier}`,
				model: `career:${g}:${tier}`,
				name: `${grade} ${tierNumeral(tier)}`,
				number: from,
			});
		});
	}
	const prestige: Medal[] = [];
	METALS.forEach((metal, m) => {
		for (let stars = 1; stars <= 5; stars += 1) {
			const from = prestigeFrom(m, stars);
			const earned = best >= from;
			prestige.push({
				art: { kind: "level", level: "career", value: from },
				detail: earned ? `Reached at level ${formatNumberFull(from)}` : null,
				earned,
				family: "prestige",
				how: `Reach career level ${formatNumberFull(from)}.`,
				id: `prestige-${m}-${stars}`,
				model: `prestige:${m}:${stars}`,
				name: `${metal} ${"★".repeat(stars)}`,
				number: from,
			});
		}
	});
	return [
		group(
			"career",
			"Career",
			"A grade every 25 levels, six grades in each of eight tiers. Rebirths keep them.",
			career
		),
		group(
			"prestige",
			"Career prestige",
			"From level 1,201, a step every 100 levels: five metals of five stars.",
			prestige
		),
	];
}

function legacyDetail(
	earned: boolean,
	generation: 1 | 2 | 3,
	year: number | null
): string | null {
	if (!earned) {
		return null;
	}
	if (generation === 3) {
		return "On Titan 3";
	}
	if (generation === 2) {
		return year ? `Joined Titan 2 in ${year}` : "On Titan 2 from its start";
	}
	return "From Titan 1";
}

function collectorGroup(
	of: "items" | "cards",
	progress: { complete: boolean; level: number } | null
): MedalGroup {
	const what = of === "items" ? "Item collector" : "Card collector";
	const thing =
		of === "items" ? "items in the collection book" : "trading cards";
	const lv = progress?.level ?? 0;
	const medals: Medal[] = COLLECTOR_RANKS.map((rankName, r) => {
		const from = collectorFrom(r);
		const earned = lv >= from;
		return {
			art: { complete: false, kind: "collector", of, value: from },
			detail: earned
				? `Reached at ${what.toLowerCase()} level ${formatNumberFull(from)}`
				: null,
			earned,
			family: "collector",
			how: `Reach ${what.toLowerCase()} level ${formatNumberFull(from)}: collect more ${thing}.`,
			id: `collector-${of}-${r}`,
			model: `collector:${of}:${r}:0`,
			name: `${what}, ${rankName}`,
			number: from,
		} satisfies Medal;
	});
	// The Completionist look is worn at the rank the player is at.
	const rank = Math.min(
		COLLECTOR_RANKS.length - 1,
		Math.floor(Math.max(1, lv) / 5)
	);
	const complete = Boolean(progress?.complete);
	medals.push({
		art: { complete: true, kind: "collector", of, value: Math.max(1, lv) },
		detail: complete
			? `Everything collected at level ${formatNumberFull(lv)}`
			: null,
		earned: complete,
		family: "collector",
		how: `Own every one of the ${thing}.`,
		id: `collector-${of}-complete`,
		model: `collector:${of}:${rank}:1`,
		name: `${what}, Completionist`,
		number: Math.max(1, lv),
	});
	return group(
		"collector",
		what,
		of === "items"
			? "Points for every item in each section it is in and for every finished section; a new rank every 5 levels."
			: "Points for every unique card and every finished series; a new rank every 5 levels.",
		medals
	);
}

function rebirthGroup(sources: MedalSources): MedalGroup {
	const count = sources.levels?.rebirths ?? 0;
	const soFar =
		count === 1
			? "1 rebirth so far"
			: `${formatNumberFull(count)} rebirths so far`;
	return group(
		"rebirth",
		"Rebirth",
		"Kept for good: start your level over and keep the badge.",
		REBIRTH_BADGES.map((n) => ({
			art: { kind: "rebirth", rebirths: n },
			detail: count >= n ? soFar : null,
			earned: count >= n,
			family: "rebirth",
			how: `Rebirth ${n === 1 ? "once" : `${formatNumberFull(n)} times`}.`,
			id: `rebirth-${n}`,
			model: `rebirth:${n}`,
			name: n === 1 ? "1 rebirth" : `${formatNumberFull(n)} rebirths`,
		}))
	);
}

/**
 * Whether a player holds a generation's legacy medal (#1331). Every Titan
 * they were on gives one: a Titan 1 player came over to Titan 2 with their
 * account (it is on Titan 2's list), so they hold both medals.
 */
function legacyEarned(owned: ReadonlySet<string>, generation: 1 | 2 | 3) {
	if (generation === 3) {
		return owned.has(LEGACY_BADGE_TITAN3);
	}
	return generation === 1
		? owned.has(LEGACY_BADGE_TITAN1)
		: owned.has(LEGACY_BADGE_TITAN2) || owned.has(LEGACY_BADGE_TITAN1);
}

/** How to get each legacy medal, and its name. */
const LEGACY_MEDALS = {
	1: {
		how: "Only for Titan 2 accounts from before June 2018, who came over from Titan 1.",
		name: "Titan 1 medal",
	},
	2: {
		how: "Only for players from Titan 2, Titan 1 players included.",
		name: "Titan 2 Legacy",
	},
	3: {
		how: "Sign in to titan.tf or play on a Titan server.",
		name: "Titan 3 medal",
	},
} as const;

function legacyGroup(sources: MedalSources): MedalGroup {
	const owned = new Set(sources.flair?.owned ?? []);
	const year = sources.flair?.badgeYear ?? null;
	return group(
		"legacy",
		"Legacy medals",
		"One for each Titan you were on, by your Steam account. The first two are only for players who were on Titan 2.",
		([1, 2, 3] as const).map((generation) => {
			const earned = legacyEarned(owned, generation);
			return {
				art: {
					generation,
					kind: "legacy",
					year: generation === 2 ? year : null,
				},
				detail: legacyDetail(earned, generation, year),
				earned,
				family: "legacy",
				how: LEGACY_MEDALS[generation].how,
				id: `legacy-${generation}`,
				model: `legacy:${generation}`,
				name: LEGACY_MEDALS[generation].name,
				year: generation === 2 ? year : null,
			} satisfies Medal;
		})
	);
}

/**
 * A medal is never taken back: one the player was given stays earned, also
 * when its battle pass is over or a collector level went down (#5792).
 */
function withGranted(g: MedalGroup, granted: ReadonlySet<string>): MedalGroup {
	if (!g.medals.some((m) => !m.earned && granted.has(m.id))) {
		return g;
	}
	return group(
		g.family,
		g.title,
		g.note,
		g.medals.map((m) =>
			!m.earned && granted.has(m.id)
				? { ...m, detail: "Earned earlier, and kept for good", earned: true }
				: m
		)
	);
}

/** Every medal group, in the collection's order. */
export function medalCollection(sources: MedalSources): MedalGroup[] {
	const byNumber = new Map<number, SeasonLook>(
		sources.seasonList.map((s) => [s.number, s])
	);
	// Medals not earned yet show what the newest season would give.
	const preview = sources.seasonList[0] ?? NO_SEASON;
	const { levels } = sources;
	const careerBest = Math.max(levels?.careerLifetime ?? 0, levels?.career ?? 0);
	const granted = new Set(sources.progress?.granted ?? []);
	return [
		...careerGroups(careerBest),
		seasonCardGroup(sources, byNumber),
		passGroup(sources),
		collectorGroup("items", levels?.items ?? null),
		collectorGroup("cards", levels?.cards ?? null),
		rebirthGroup(sources),
		seasonEndGroup(sources, byNumber, preview),
		seasonRankGroup(sources, preview),
		legacyGroup(sources),
		...familyGroups(sources),
	].map((g) => withGranted(g, granted));
}
