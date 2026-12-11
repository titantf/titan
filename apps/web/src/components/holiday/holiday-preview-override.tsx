"use client";

import { useEffect } from "react";

import {
	HOLIDAY_ALIAS,
	HOLIDAY_SEASON,
	readHolidayOverride,
} from "@/lib/holiday";

/**
 * Preview switch for the Christmas look, for design previews and screenshots
 * before 1 December. Reads `?holiday=1` / `?holiday=0` (kept in sessionStorage
 * for the visit) and sets or clears `data-season="christmas"` on <html>.
 * Without an override it does nothing, unless `fallback` says what to show.
 * It puts <html> back as it was on unmount. The live switch is Engineering's
 * (date + the user's setting); this is never mounted in a layout.
 */
export function HolidayPreviewOverride({ fallback }: { fallback?: boolean }) {
	useEffect(() => {
		let store: Storage | null = null;
		try {
			store = window.sessionStorage;
		} catch {
			store = null;
		}
		const on = readHolidayOverride(window.location.search, store) ?? fallback;
		if (on === undefined) {
			return;
		}
		const html = document.documentElement;
		const before = {
			holiday: html.getAttribute("data-holiday"),
			season: html.getAttribute("data-season"),
		};
		if (on) {
			html.setAttribute("data-season", HOLIDAY_SEASON);
			html.setAttribute("data-holiday", HOLIDAY_ALIAS);
		} else {
			if (before.season === HOLIDAY_SEASON) {
				html.removeAttribute("data-season");
			}
			html.removeAttribute("data-holiday");
		}
		return () => {
			for (const [name, value] of [
				["data-season", before.season],
				["data-holiday", before.holiday],
			] as const) {
				if (value === null) {
					html.removeAttribute(name);
				} else {
					html.setAttribute(name, value);
				}
			}
		};
	}, [fallback]);

	return null;
}
