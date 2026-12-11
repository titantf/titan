/**
 * Season themes: a season can wear a dressed-up look instead of its spot on
 * the 2026 gradient. Today there is one, the Christmas Season: Season 1, and
 * any season that runs in December, wears pine, berry, candle gold and snow
 * (`[data-season-motif="xmas"]` in xmas-season.css).
 *
 * Pure (no React, no DOM), so it is unit tested and safe on the server.
 */

import type { SeasonLook } from "./season-look";
import { seasonColor, seasonTitle } from "./season-look";

export type SeasonMotif = "xmas";

/** The Christmas colours. The hero is a night stage in both site themes. */
export const XMAS_PALETTE = {
	/** Deep pine, the velvet of the crest and the garland. */
	pine: "#15583c",
	pineDeep: "#0b2f21",
	/** Cranberry, ribbons and wax. */
	berry: "#b5153c",
	berryDeep: "#760a25",
	/** Candle gold, the level bar and stitching. */
	gold: "#f2c76b",
	/** Snow and frost. */
	snow: "#f7fbff",
	frost: "#cfe6f5",
	/** The cold night behind it all. */
	night: "#0a1526",
} as const;

export type SeasonPalette = typeof XMAS_PALETTE;

export interface SeasonTheme {
	/** One solid colour for fills (the level bar). */
	color: string;
	/** Null for a season that wears its gradient spot. */
	motif: SeasonMotif | null;
	/** The big title: "Christmas Season", or the month / the season's own name. */
	name: string;
	/** Null for the default look. */
	palette: SeasonPalette | null;
}

type ThemeInput = Pick<SeasonLook, "number" | "startsAt"> & {
	name?: string;
};

/** Season 1 is the Christmas Season, whenever it ends up starting. */
const CHRISTMAS_NUMBERS = new Set([1]);

/**
 * Whether a season is a Christmas one: Season 1, or a season that runs in
 * December (UTC). The start is read two days in, so a start written in a
 * timezone a few hours before 1 Dec still counts as December.
 */
export function isChristmasSeason(season: ThemeInput): boolean {
	if (CHRISTMAS_NUMBERS.has(season.number)) {
		return true;
	}
	const start = new Date(season.startsAt).getTime();
	if (Number.isNaN(start)) {
		return false;
	}
	return new Date(start + 2 * 86_400_000).getUTCMonth() === 11;
}

function titleOf(season: ThemeInput): string {
	return seasonTitle({
		name: season.name ?? "",
		number: season.number,
		startsAt: season.startsAt,
	});
}

/** A name of its own, not the API's generic "Season N". */
function ownName(season: ThemeInput): string | null {
	const name = (season.name ?? "").trim();
	return name && name.toLowerCase() !== `season ${season.number}` ? name : null;
}

/**
 * The look a season wears. The Christmas Season is titled "Christmas Season"
 * (a season given a name of its own keeps it), wears the Christmas palette
 * and the `xmas` motif. Every other season keeps its gradient spot.
 */
export function seasonTheme(season: ThemeInput): SeasonTheme {
	if (isChristmasSeason(season)) {
		return {
			color: XMAS_PALETTE.gold,
			motif: "xmas",
			name: ownName(season) ?? "Christmas Season",
			palette: XMAS_PALETTE,
		};
	}
	return {
		color: seasonColor(season),
		motif: null,
		name: titleOf(season),
		palette: null,
	};
}
