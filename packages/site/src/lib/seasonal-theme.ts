/**
 * Seasonal themes: which one is on, and the settings every seasonal piece
 * shares. Ported from the owner's portfolio-dex (lib/seasons.ts).
 *
 * While a season is on, <html> carries `data-season="<id>"` (set by the root
 * layout from the date, or by SeasonSync from a `?season=` preview). Colours
 * and decorations hang off that one attribute: the CSS tokens are in the
 * `[data-season]` block of src/seasonal.css, the rest is here.
 *
 * This module is plain TypeScript (no React), so the server layout and the
 * unit tests can use it.
 */

import {
	CHRISTMAS_END,
	CHRISTMAS_START,
	type YearMoment,
} from "@hype/contracts/christmas-season";

export const SEASON_IDS = ["christmas"] as const;
export type Season = (typeof SEASON_IDS)[number];

interface SeasonWindow {
	/** First moment after the season, UTC. May be in the next year. */
	end: YearMoment;
	label: string;
	/** First moment of the season, UTC. */
	start: YearMoment;
}

export const SEASONS: Record<Season, SeasonWindow> = {
	// 1 Dec 00:00 UTC up to (not including) 2 Jan 16:00 UTC, with New Year.
	christmas: {
		end: CHRISTMAS_END,
		label: "Christmas",
		start: CHRISTMAS_START,
	},
};

/** `?season=christmas` previews a season, `?season=off` hides it. */
export const SEASON_QUERY = "season";
/** The preview lasts for the tab (sessionStorage), across page changes. */
export const SEASON_PREVIEW_KEY = "titan-season-preview";
/** This tab's preview, or null. */
export function readSeasonPreview(): string | null {
	try {
		return sessionStorage.getItem(SEASON_PREVIEW_KEY);
	} catch {
		return null;
	}
}
/** `?season=auto` drops the preview and goes back to the date. */
export const SEASON_AUTO = "auto";

/** The snow switch, saved per device. "off" when the viewer turned it off. */
export const SNOW_STORAGE_KEY = "titan-snow";

/** About as many flakes as portfolio-dex, fewer on small screens. */
export const SNOW = {
	desktopFlakes: 50,
	phoneFlakes: 22,
	/** Below this window width (px) the phone count is used. */
	phoneWidth: 640,
	/** Flake radius range in CSS pixels. */
	radius: [0.6, 2.6] as const,
	/** Fall speed range in CSS pixels per frame at 60 fps. */
	speed: [0.5, 1.6] as const,
	/** Sideways drift range in CSS pixels per frame at 60 fps. */
	wind: [-0.4, 0.9] as const,
} as const;

function inWindow(span: SeasonWindow, now: Date): boolean {
	const t = now.getTime();
	const year = now.getUTCFullYear();
	const wraps = Date.UTC(year, ...span.end) <= Date.UTC(year, ...span.start);
	// A window that runs into the next year can be open from last year's start.
	for (const startYear of wraps ? [year - 1, year] : [year]) {
		const start = Date.UTC(startYear, ...span.start);
		const end = Date.UTC(startYear + (wraps ? 1 : 0), ...span.end);
		if (t >= start && t < end) {
			return true;
		}
	}
	return false;
}

/** The season the date puts us in, or null. */
export function seasonAt(now: Date = new Date()): Season | null {
	return SEASON_IDS.find((id) => inWindow(SEASONS[id], now)) ?? null;
}

/** Milliseconds until a season next starts or ends, always more than 0. */
export function seasonWait(now: Date = new Date()): number {
	const t = now.getTime();
	const year = now.getUTCFullYear();
	const turns = SEASON_IDS.flatMap((id) => [SEASONS[id].start, SEASONS[id].end])
		.flatMap((moment) => [
			Date.UTC(year, ...moment),
			Date.UTC(year + 1, ...moment),
		])
		.filter((turn) => turn > t);
	return Math.min(...turns) - t;
}

export function isSeason(value: unknown): value is Season {
	return SEASON_IDS.includes(value as Season);
}

/**
 * A `?season=` value: a season id, "off", "auto" (clear the preview) or
 * null for anything else.
 */
export function parseSeasonOverride(
	value: string | null | undefined
): Season | "off" | typeof SEASON_AUTO | null {
	const v = value?.trim().toLowerCase();
	if (v === "off" || v === SEASON_AUTO) {
		return v;
	}
	return isSeason(v) ? v : null;
}

/** The season to show: a preview wins over the date. */
export function resolveSeason(
	now: Date,
	override?: string | null
): Season | null {
	const parsed = parseSeasonOverride(override);
	if (parsed === "off") {
		return null;
	}
	if (parsed && parsed !== SEASON_AUTO) {
		return parsed;
	}
	return seasonAt(now);
}
