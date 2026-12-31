import type { AdminRank } from "@hype/contracts/admin-xp";
import { COLLECTOR_RANKS } from "@hype/contracts/collector-levels";
import { donorStep } from "@hype/contracts/donor-levels";
import { REBIRTH_BADGES } from "@hype/contracts/rebirth";
import { type CommunityRole, roleLevelStep } from "@hype/contracts/role-levels";

import { kitMedal } from "@/components/badges-3d/medal-kit";
import { trophyOf } from "@/components/badges-3d/trophy-kit";
import {
	adminLevelLook,
	careerRank,
	contributorStep,
	GRADES,
	METALS,
	type SeasonRim,
	seasonRank,
} from "@/components/progression/level-badge-model";
import {
	type RankMetal,
	rankLook,
} from "@/components/seasons/season-rank-badge";
import { formatNumber } from "@/lib/format";

/*
 * The 3D badge and medal models (titan#450): one GLB per badge, keyed by the
 * root node's `extras.badge`. These builders turn the site's own badge models
 * (level-badge-model.ts, the rebirth badges, the season medals, the legacy
 * medals) into those keys, and a key into its file under
 * apps/web/public/badges-3d/. Pure, no three.js: safe to import anywhere.
 *
 *   career:<grade 0-5>:<tier 1-8>        prestige:<metal 0-4>:<stars 1-5>
 *   season:<rim>:<stars 0-5>             pass:<number|star>
 *   collector:<items|cards>:<rank 0-5>:<complete 0/1>
 *   rebirth:<1,2,3,4,5,10,25,50>         legacy:<1|2|3>
 *   season-end:<kind>[:xmas]             season-rank:<metal>[:xmas]
 *   admin:<rank>[:<step>]                contributor-level:<1-5>
 *   donor-level:<1-5>                    <hero|youtube|twitch>-level:<1-5>
 *
 * The admin and role level badges (#1240, #676, #1431) have no models
 * yet: their keys also pick the designer's art (staff-badge-art.ts).
 *
 * The family medals of titan#769 (contributor, donor, years, smissmas,
 * secret-santa, challenges, contracts, card-set) take their keys from
 * medal-kit.ts.
 * The guild trophies (trophy:<kind>, #1689) have no file: they are built in
 * code from trophy-kit.ts, so their key is also their address.
 */

/** A model's key, as in its root node's `extras.badge`. */
export type BadgeKey = string;

/**
 * Where the models live. Versioned: the files are served immutable, so a
 * changed model goes in a new folder (v2), never over an old file.
 */
export const BADGE_MODEL_BASE = "/badges-3d/v1";

export type LevelBadgeKind = "career" | "season" | "pass" | "items" | "cards";

/** Collector rank of a collector level, as the 2D badge picks it. */
const collectorRank = (level: number) =>
	Math.min(COLLECTOR_RANKS.length - 1, Math.max(0, Math.floor(level / 5)));

const wholeLevel = (level: number) =>
	Number.isFinite(level) ? Math.max(1, Math.floor(level)) : 1;

/** The career badge of a level: a grade shield or a prestige medal. */
export function careerBadgeKey(level: number): BadgeKey {
	const rank = careerRank(level);
	return rank.kind === "prestige"
		? `prestige:${rank.metal}:${rank.stars}`
		: `career:${rank.grade}:${rank.tier}`;
}

/** The season level card of a season level. */
export function seasonBadgeKey(level: number): BadgeKey {
	const { rim, stars } = seasonRank(level);
	return `season:${rim}:${stars}`;
}

/** An item or card collector badge (`complete`: the Completionist look). */
export function collectorBadgeKey(
	kind: "items" | "cards",
	level: number,
	complete = false
): BadgeKey {
	return `collector:${kind}:${collectorRank(wholeLevel(level))}:${complete ? 1 : 0}`;
}

/** The battle pass ticket: with its number, or the star one for small sizes. */
export const passBadgeKey = (withNumber = true): BadgeKey =>
	withNumber ? "pass:number" : "pass:star";

/** The key of a `LevelBadge` (level-badge.tsx) of `kind` at `level`. */
export function levelBadgeKey(
	kind: LevelBadgeKind,
	level: number,
	{ complete = false, showNumber = true } = {}
): BadgeKey {
	switch (kind) {
		case "season":
			return seasonBadgeKey(level);
		case "pass":
			return passBadgeKey(showNumber);
		case "items":
		case "cards":
			return collectorBadgeKey(kind, level, complete);
		default:
			return careerBadgeKey(level);
	}
}

/**
 * A rebirth badge. Only the earned milestones (REBIRTH_BADGES) have a model,
 * their "R<n>" struck in: null for any other count (draw the 2D badge).
 */
export function rebirthBadgeKey(rebirths: number): BadgeKey | null {
	return REBIRTH_BADGES.includes(rebirths) ? `rebirth:${rebirths}` : null;
}

export type SeasonEndKind =
	"top1" | "top10" | "top100" | "level5" | "level15" | "level30" | "level50";

const SEASON_END_KINDS: readonly string[] = [
	"top1",
	"top10",
	"top100",
	"level5",
	"level15",
	"level30",
	"level50",
];

/** A season-end medal (season-badge-art.tsx); `xmas` for the Christmas Season. */
export function seasonEndBadgeKey(kind: string, xmas = false): BadgeKey | null {
	return SEASON_END_KINDS.includes(kind)
		? `season-end:${kind}${xmas ? ":xmas" : ""}`
		: null;
}

/** The metal of a final season place, as the 2D medal picks it. */
export const seasonRankMetal = (place: number): RankMetal =>
	rankLook(place).metal;

/** The season rank medal of a final place (season-rank-badge.tsx). */
export const seasonRankBadgeKey = (place: number, xmas = false): BadgeKey =>
	`season-rank:${seasonRankMetal(place)}${xmas ? ":xmas" : ""}`;

/** A legacy medal (legacy-medal.tsx): Titan 1, 2 or 3. */
export const legacyBadgeKey = (generation: 1 | 2 | 3): BadgeKey =>
	`legacy:${generation}`;

/**
 * An admin level badge: the rank and the level's step within it (Paragon
 * stops at its last look), or the rank alone when the level is not shown.
 */
export function adminBadgeKey(rank: AdminRank, level?: number): BadgeKey {
	const look = adminLevelLook(rank, level);
	return look.step === null
		? `admin:${look.rank}`
		: `admin:${look.rank}:${look.step}`;
}

/** A contributor level badge (1 to 5). Not `contributor:`, the #769 medals. */
export const contributorLevelBadgeKey = (level: number): BadgeKey =>
	`contributor-level:${contributorStep(level)}`;

/** A donor level badge (1 to 5). Not `donor:`, the #769 medals. */
export const donorLevelBadgeKey = (level: number): BadgeKey =>
	`donor-level:${donorStep(level)}`;

/** A Hero, YouTube or Twitch level badge (1 to 5). */
export const communityLevelBadgeKey = (
	role: CommunityRole,
	level: number
): BadgeKey => `${role}-level:${Math.max(1, roleLevelStep(level))}`;

/* ------------------------------ key -> model ------------------------------ */

const RIMS: readonly SeasonRim[] = [
	"plain",
	"bronze",
	"silver",
	"gold",
	"spectrum",
];
const RANK_METALS: readonly RankMetal[] = [
	"australium",
	"gold",
	"silver",
	"bronze",
	"steel",
	"tin",
];

const lower = (s: string | undefined) => s?.toLowerCase();
const DIGITS = /^\d+$/;

/** An integer part of a key within [min, max], else null. */
function int(part: string | undefined, min: number, max: number) {
	if (!(part && DIGITS.test(part))) {
		return null;
	}
	const n = Number(part);
	return n >= min && n <= max ? n : null;
}

/** "" with no Christmas part, "-xmas" with one, null for anything else. */
const xmasSuffix = (part: string | undefined) => {
	if (part === undefined) {
		return "";
	}
	return part === "xmas" ? "-xmas" : null;
};

type Parts = (string | undefined)[];

/** Each family's file name from the parts after its name, or null. */
const FAMILY_FILES: Record<string, (parts: Parts) => string | null> = {
	career: ([a, b, c]) => {
		const grade = lower(GRADES[int(a, 0, 5) ?? -1]);
		const tier = int(b, 1, 8);
		return grade && tier && c === undefined ? `career-${grade}-${tier}` : null;
	},
	collector: ([a, b, c, d]) => {
		const rank = lower(COLLECTOR_RANKS[int(b, 0, 5) ?? -1]);
		const complete = int(c, 0, 1);
		const ok =
			(a === "items" || a === "cards") &&
			rank &&
			complete !== null &&
			d === undefined;
		return ok ? `collector-${a}-${rank}${complete ? "-complete" : ""}` : null;
	},
	legacy: ([a, b]) =>
		int(a, 1, 3) && b === undefined ? `legacy-titan-${int(a, 1, 3)}` : null,
	pass: ([a, b]) =>
		(a === "number" || a === "star") && b === undefined ? `pass-${a}` : null,
	prestige: ([a, b, c]) => {
		const metal = lower(METALS[int(a, 0, 4) ?? -1]);
		const stars = int(b, 1, 5);
		return metal && stars && c === undefined
			? `prestige-${metal}-${stars}`
			: null;
	},
	rebirth: ([a, b]) => {
		const n = int(a, 1, 1000);
		return n && REBIRTH_BADGES.includes(n) && b === undefined
			? `rebirth-${n}`
			: null;
	},
	season: ([a, b, c]) => {
		const stars = int(b, 0, 5);
		if (!RIMS.includes(a as SeasonRim) || stars === null || c !== undefined) {
			return null;
		}
		if (stars === 0) {
			return `season-${a}`;
		}
		// Stars come only on the spectrum card.
		return a === "spectrum" ? `season-spectrum-${stars}` : null;
	},
	"season-end": ([a, b, c]) => {
		const suffix = xmasSuffix(b);
		return a && SEASON_END_KINDS.includes(a) && suffix !== null && !c
			? `season-end-${a}${suffix}`
			: null;
	},
	"season-rank": ([a, b, c]) => {
		const suffix = xmasSuffix(b);
		return a && RANK_METALS.includes(a as RankMetal) && suffix !== null && !c
			? `season-rank-${a}${suffix}`
			: null;
	},
};

/** The model file's name (no folder, no extension) of a key, or null. */
export function badgeModelName(key: BadgeKey): string | null {
	const [family = "", ...parts] = key.split(":");
	const file = Object.hasOwn(FAMILY_FILES, family)
		? FAMILY_FILES[family]
		: undefined;
	return file ? file(parts) : (kitMedal(key)?.file ?? null);
}

/** The model's URL for a key, or null when no model has that key. */
export function badgeModelUrl(key: BadgeKey | null | undefined): string | null {
	if (key && trophyOf(key)) {
		return key;
	}
	const name = key ? badgeModelName(key) : null;
	return name ? `${BADGE_MODEL_BASE}/${name}.glb` : null;
}

/* --------------------------------- numbers -------------------------------- */

/** The number as the 2D badge shows it ("812", "11.7K"). */
export const badgeNumberText = (n: number): string =>
	formatNumber(wholeLevel(n));

/**
 * The site's type size for a number as shown (commas and suffixes count),
 * the same steps as LevelNumber: 1-2 characters 17, 3 14, 4-5 11.5, else 9.5.
 * A model's `extras.number.sizes` holds the same table.
 */
export function badgeNumberSize(shown: string): number {
	const chars = shown.length;
	if (chars <= 2) {
		return 17;
	}
	if (chars === 3) {
		return 14;
	}
	return chars <= 5 ? 11.5 : 9.5;
}

/** Type size of a season place on the medal's face ("#1", "#37", "#100"). */
export function seasonPlaceSize(place: string, small: boolean): number {
	const sizes: Record<number, number> = { 2: 40, 3: 34 };
	const size = sizes[place.length] ?? 27;
	return small ? size * 1.15 : size;
}
