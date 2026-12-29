"use client";

import {
	OWN_SITE_THEME,
	parseWornSiteTheme,
	type SiteThemeId,
	type WornSiteThemeId,
} from "@hype/contracts/site-themes";
import { useCallback, useSyncExternalStore } from "react";

import {
	DEFAULT_LOOK,
	LOOK_COOKIE,
	LOOK_COOKIE_MAX_AGE,
	type Look,
	lookAttributes,
	type OwnSiteStyle,
	parseAccent,
	parseDepth,
	parseLite,
	serializeLook,
} from "@/lib/accent";
import { dressOwnSite } from "@/lib/dress-own-site";
import {
	NAVBAR_PROPERTIES,
	navbarProperties,
	parseNavbarValue,
} from "@/lib/navbar";

const listeners = new Set<() => void>();

/** Calls `listener` after each change of the look; the answer ends it. */
export function subscribeLook(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

const SITE_THEME_ATTRIBUTE = "data-site-theme";

/** A site theme that is only tried on (#1784), over the worn one. */
let tried: { shown: SiteThemeId; worn: WornSiteThemeId | null } | null = null;

// One string per state, so useSyncExternalStore sees a stable snapshot.
const readKey = () => {
	const { dataset } = document.documentElement;
	const siteTheme = tried ? tried.worn : parseWornSiteTheme(dataset.siteTheme);
	return `${parseAccent(dataset.accent)}|${parseDepth(dataset.depth)}|${"fullWidth" in dataset ? 1 : 0}|${"quiet" in dataset ? 1 : 0}|${dataset.flairOthers === "off" ? 0 : 1}|${dataset.navbar ?? ""}|${"navbarInverse" in dataset ? 1 : 0}|${"navDock" in dataset ? 1 : 0}|${parseLite(dataset.liteChoice)}|${"lite" in dataset ? 1 : 0}|${siteTheme ?? ""}`;
};
// The default look has no nav colour and no site theme: those parts are empty
// and 0.
const serverKey = () =>
	`${DEFAULT_LOOK.accent}|${DEFAULT_LOOK.depth}|${DEFAULT_LOOK.fullWidth ? 1 : 0}|${DEFAULT_LOOK.quiet ? 1 : 0}|${DEFAULT_LOOK.flairOthers ? 1 : 0}||0|${DEFAULT_LOOK.navDock ? 1 : 0}|${DEFAULT_LOOK.lite}|0|`;

function fromKey(key: string): Look {
	const [
		accent,
		depth,
		fullWidth,
		quiet,
		flairOthers,
		navbar,
		navbarInverse,
		navDock,
		liteChoice,
		liteNow,
		siteTheme,
	] = key.split("|");
	const lite = parseLite(liteChoice);
	return {
		accent: parseAccent(accent),
		depth: parseDepth(depth),
		flairOthers: flairOthers !== "0",
		fullWidth: fullWidth === "1",
		lite,
		// Only "auto" keeps what was found; a pick of On or Off settles it.
		liteAuto: lite === "auto" && liteNow === "1",
		navDock: navDock === "1",
		navbar: parseNavbarValue(navbar, navbarInverse === "1"),
		quiet: quiet === "1",
		siteTheme: parseWornSiteTheme(siteTheme),
	};
}

/** The look on <html> now (outside React: event handlers, effects). */
export const readLook = (): Look => fromKey(readKey());

/** Writes a look to <html> and to the cookie, and tells every subscriber. */
export function applyLook(next: Look) {
	const root = document.documentElement;
	for (const [name, value] of Object.entries(lookAttributes(next))) {
		if (value === undefined) {
			root.removeAttribute(name);
		} else {
			root.setAttribute(name, value);
		}
	}
	// The page keeps the theme that is tried on; the one below it changed.
	if (tried) {
		tried = { ...tried, worn: next.siteTheme };
		root.setAttribute(SITE_THEME_ATTRIBUTE, tried.shown);
	}
	if (next.siteTheme !== OWN_SITE_THEME) {
		dressOwnSite(root, null);
	}
	const properties = navbarProperties(next.navbar);
	for (const name of NAVBAR_PROPERTIES) {
		const value = properties[name];
		if (value === undefined) {
			root.style.removeProperty(name);
		} else {
			root.style.setProperty(name, value);
		}
	}
	// biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is not in every supported browser yet.
	document.cookie = `${LOOK_COOKIE}=${encodeURIComponent(serializeLook(next))}; path=/; max-age=${LOOK_COOKIE_MAX_AGE}; samesite=lax`;
	for (const listener of listeners) {
		listener();
	}
}

/** Wears an own design on the whole website, with the colours it needs. */
export function wearOwnSite(style: OwnSiteStyle) {
	dressOwnSite(document.documentElement, style);
	applyLook({ ...readLook(), siteTheme: OWN_SITE_THEME });
}

/**
 * Shows a site theme on this page without wearing it (null: back to the worn
 * one). Neither the look nor the cookie knows of it, so nothing saves it and a
 * reload ends it. How long it stays: components/site-themes/try-store.ts.
 */
export function showSiteTheme(theme: SiteThemeId | null) {
	const worn = readLook().siteTheme;
	const shown = theme ?? worn;
	tried = theme ? { shown: theme, worn } : null;
	if (shown) {
		document.documentElement.setAttribute(SITE_THEME_ATTRIBUTE, shown);
	} else {
		document.documentElement.removeAttribute(SITE_THEME_ATTRIBUTE);
	}
}

/**
 * The viewer's look and a setter for part of it. The attributes on <html>
 * are the source of truth (the server sets them from the cookie); the setter
 * changes them at once and writes the cookie for the next page load. Saving
 * to the account is the caller's job (useSaveLook).
 */
export function useLook() {
	const key = useSyncExternalStore(subscribeLook, readKey, serverKey);
	const look = fromKey(key);
	const setLook = useCallback((patch: Partial<Look>) => {
		applyLook({ ...fromKey(readKey()), ...patch });
	}, []);
	return { look, setLook };
}
