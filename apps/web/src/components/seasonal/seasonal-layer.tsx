"use client";

import dynamic from "next/dynamic";
import { useEffect } from "react";

import { useSnowFalling } from "@/hooks/use-seasonal-theme";
import {
	parseSeasonOverride,
	resolveSeason,
	SEASON_AUTO,
	SEASON_PREVIEW_KEY,
	SEASON_QUERY,
} from "@/lib/seasonal-theme";

// A fixed full-screen canvas drawn after hydration only: its own chunk,
// loaded when snow falls.
const Snowfall = dynamic(() => import("./snowfall").then((m) => m.Snowfall), {
	ssr: false,
});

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

/**
 * Applies a `?season=` preview to <html>. The server layout already set
 * `data-season` from the date; a preview (`christmas` or `off`) lasts for the
 * tab, and `?season=auto` ends it.
 */
function useSeasonPreview() {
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
		if (!preview && query !== SEASON_AUTO) {
			return; // no preview: the date decided on the server
		}
		const season = resolveSeason(new Date(), preview);
		const root = document.documentElement;
		if (season) {
			root.setAttribute("data-season", season);
		} else {
			root.removeAttribute("data-season");
		}
	}, []);
}

/** Season preview and the falling snow, for every page of the site. */
export function SeasonalLayer() {
	useSeasonPreview();
	const falling = useSnowFalling();
	return falling ? <Snowfall /> : null;
}
