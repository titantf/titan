"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

import { useLook } from "@/hooks/use-look";
import {
	usePrefersReducedMotion,
	useSnowFalling,
} from "@/hooks/use-seasonal-theme";
import { useUsable } from "@/hooks/use-usable";
import {
	NEW_YEAR_QUERY,
	newYearWait,
	readNewYearPreview,
} from "@/lib/new-year-gate";
import { optionalPart } from "@/lib/optional-part";
import {
	parseSeasonOverride,
	resolveSeason,
	SEASON_AUTO,
	SEASON_PREVIEW_KEY,
	SEASON_QUERY,
	type Season,
	seasonAt,
	seasonWait,
} from "@/lib/seasonal-theme";

// A fixed full-screen canvas drawn after hydration only: its own chunk,
// loaded when snow falls.
const Snowfall = dynamic(
	() => optionalPart(import("./snowfall").then((m) => m.Snowfall)),
	{
		ssr: false,
	}
);

// The New Year look and its fireworks: a chunk of its own, loaded only around
// the turn of the year or for a preview.
const NewYear = dynamic(
	() =>
		optionalPart(
			import("@/components/new-year/new-year").then((m) => m.NewYear)
		),
	{ ssr: false }
);

/** A tab left open looks at the date again this often. */
const RECHECK_MS = 12 * 3_600_000;

function readPreview(): string | null {
	try {
		return sessionStorage.getItem(SEASON_PREVIEW_KEY);
	} catch {
		return null;
	}
}

function writePreview(value: string | null) {
	try {
		if (value) {
			sessionStorage.setItem(SEASON_PREVIEW_KEY, value);
		} else {
			sessionStorage.removeItem(SEASON_PREVIEW_KEY);
		}
	} catch {
		// Storage blocked: the preview holds for this page only.
	}
}

function showSeason(season: Season | null) {
	const root = document.documentElement;
	if (season) {
		root.setAttribute("data-season", season);
	} else {
		root.removeAttribute("data-season");
	}
}

/**
 * Applies a `?season=` preview to <html>. The server layout already set
 * `data-season` from the date; a preview (`christmas` or `off`) lasts for the
 * tab, and `?season=auto` ends it. Without a preview, a tab left open follows
 * the date: the season starts and ends in it without a reload.
 */
function useSeasonOnPage() {
	useEffect(() => {
		const query = parseSeasonOverride(
			new URLSearchParams(window.location.search).get(SEASON_QUERY)
		);
		if (query === SEASON_AUTO) {
			writePreview(null);
		} else if (query) {
			writePreview(query);
		}
		const preview = query === SEASON_AUTO ? null : (query ?? readPreview());
		if (preview || query === SEASON_AUTO) {
			showSeason(resolveSeason(new Date(), preview));
		}
		if (preview) {
			return;
		}
		// The date was decided on the server. Only a change from here on counts,
		// so a wrong clock on the device does not undo it.
		let last = seasonAt();
		let timer = 0;
		const check = () => {
			const now = new Date();
			const season = seasonAt(now);
			if (season !== last) {
				last = season;
				showSeason(season);
			}
			timer = window.setTimeout(check, Math.min(seasonWait(now), RECHECK_MS));
		};
		check();
		return () => window.clearTimeout(timer);
	}, []);
}

/**
 * Whether to load the New Year: 31 December or 1 January somewhere on Earth, or
 * a `?new-year=` preview. Not in the game's panel, where the server's own show
 * plays behind it.
 */
function useNewYearNear(): boolean {
	const [near, setNear] = useState(false);
	useEffect(() => {
		if (document.documentElement.hasAttribute("data-ingame")) {
			return;
		}
		const query = new URLSearchParams(window.location.search);
		if (query.has(NEW_YEAR_QUERY) || readNewYearPreview()) {
			setNear(true);
			return;
		}
		let timer = 0;
		const check = () => {
			const wait = newYearWait(Date.now());
			if (wait === 0) {
				setNear(true);
			} else {
				timer = window.setTimeout(check, Math.min(wait, RECHECK_MS));
			}
		};
		check();
		return () => window.clearTimeout(timer);
	}, []);
	return near;
}

/** The season of the page, the falling snow and the New Year, for every page. */
export function SeasonalLayer() {
	useSeasonOnPage();
	const snows = useSnowFalling();
	// The snow measures the page when it starts. While the page still loads,
	// that is one more layout of all of it: half a second on a slow phone.
	const usable = useUsable();
	const falling = snows && usable;
	const newYear = useNewYearNear();
	const { look } = useLook();
	const reducedMotion = usePrefersReducedMotion();
	return (
		<>
			{falling ? <Snowfall /> : null}
			{newYear && !look.quiet && !reducedMotion ? <NewYear /> : null}
		</>
	);
}
