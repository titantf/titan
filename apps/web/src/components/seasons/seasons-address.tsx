"use client";

import { useEffect } from "react";

import { SEASONS_HREF } from "@/config/leaderboard-pages";

/**
 * /leaderboards draws the running season itself (#1459). This gives the page
 * the season's own address, without a load, so a copied link and the pickers
 * (`?stat=`, `?season=`, `?country=`) work from there. Not in the effect
 * itself: Next follows the address only once its own effects have run, and
 * those of a parent run after this one.
 */
export function SeasonsAddress() {
	useEffect(() => {
		const later = setTimeout(() => {
			const { hash, search } = window.location;
			window.history.replaceState(null, "", `${SEASONS_HREF}${search}${hash}`);
		}, 0);
		return () => clearTimeout(later);
	}, []);
	return null;
}
