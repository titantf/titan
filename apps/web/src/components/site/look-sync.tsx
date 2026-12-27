"use client";

import { OWN_SITE_THEME, siteThemeOfItem } from "@hype/contracts/site-themes";
import { useTheme } from "next-themes";
import { useCallback, useEffect, useRef } from "react";

import {
	usePlayerSettings,
	useSavePlayerSettings,
} from "@/components/core/use-player-settings";
import { applyLook, readLook, useLook, wearOwnSite } from "@/hooks/use-look";
import { useMe } from "@/hooks/use-me";
import {
	type Accent,
	accentFromAccount,
	accentToAccount,
	depthFromAccount,
	type Look,
} from "@/lib/accent";
import { loadSiteThemes } from "@/lib/load-site-themes";
import {
	modeFromAccount,
	readAccountMode,
	rememberAccountMode,
} from "@/lib/mode";
import {
	type NavbarChoice,
	navbarFromAccount,
	navbarToAccount,
	sameNavbar,
} from "@/lib/navbar";
import { SiteChoiceSync } from "./site-choice-sync";

/**
 * Picks an accent: at once in this browser, and on the account when signed in,
 * so it follows the player to every device.
 */
export function useSetAccent() {
	const { data: me } = useMe();
	const { setLook } = useLook();
	const save = useSavePlayerSettings();
	const { mutate } = save;
	const signedIn = Boolean(me);
	const setAccent = useCallback(
		(accent: Accent) => {
			setLook({ accent });
			if (signedIn) {
				mutate({ accent: accentToAccount(accent) });
			}
		},
		[mutate, setLook, signedIn]
	);
	return { pending: save.isPending, setAccent };
}

/**
 * Picks the nav colour (null: the default nav), the same way: at once in this
 * browser, and on the account when signed in.
 */
export function useSetNavbar() {
	const { data: me } = useMe();
	const { setLook } = useLook();
	const save = useSavePlayerSettings();
	const { mutate } = save;
	const signedIn = Boolean(me);
	const setNavbar = useCallback(
		(navbar: NavbarChoice | null) => {
			setLook({ navbar });
			if (signedIn) {
				mutate(navbarToAccount(navbar));
			}
		},
		[mutate, setLook, signedIn]
	);
	return { pending: save.isPending, setNavbar };
}

/** Signed in only: brings the account's look into this browser. */
function AccountLook() {
	const { data } = usePlayerSettings();
	const { setTheme } = useTheme();
	const {
		accent,
		appearance,
		fullWidth,
		navbar,
		navbarIntensity,
		navbarInverse,
	} = data?.values ?? {};
	// The Appearance mode (theme and depth) follows the account when it was
	// changed on another device. A pick made here is remembered first
	// (hooks/use-mode.ts), so its own save never comes back over this
	// browser's sun and moon toggle. The first time a browser sees the
	// account, only Classic Titan and Navy are brought in: they need the dark
	// theme to show at all, and every older mode keeps working as it did.
	useEffect(() => {
		const mode = modeFromAccount(appearance ?? "");
		if (!mode) {
			return;
		}
		const seen = readAccountMode();
		if (seen === mode.dark) {
			return;
		}
		rememberAccountMode(mode.dark);
		if (seen === null && mode.id !== "classic" && mode.id !== "navy") {
			return;
		}
		setTheme(mode.theme);
		const current = readLook();
		if (current.depth !== mode.depth) {
			applyLook({ ...current, depth: mode.depth });
		}
	}, [appearance, setTheme]);
	useEffect(() => {
		if (
			accent === undefined ||
			appearance === undefined ||
			fullWidth === undefined ||
			navbar === undefined ||
			navbarIntensity === undefined ||
			navbarInverse === undefined
		) {
			return;
		}
		const current = readLook();
		// Quiet, the docked menu and the flair switch are settled by
		// SiteChoiceSync, and low performance mode is about this device: this
		// browser's choice stays.
		const next: Look = {
			...current,
			accent: accentFromAccount(accent),
			depth:
				depthFromAccount(modeFromAccount(appearance)?.dark ?? 0) ??
				current.depth,
			fullWidth,
			navbar: navbarFromAccount({ navbar, navbarIntensity, navbarInverse }),
		};
		if (
			next.accent !== current.accent ||
			next.fullWidth !== current.fullWidth ||
			next.depth !== current.depth ||
			!sameNavbar(next.navbar, current.navbar)
		) {
			applyLook(next);
		}
	}, [accent, appearance, fullWidth, navbar, navbarIntensity, navbarInverse]);
	return null;
}

/**
 * The site theme the viewer wears (#1784) on <html>: put on, taken off, sold
 * or traded away, on this device or another. The page came with it from the
 * server (app/layout.tsx); signed out there is none. The colours of an own
 * design (#1947) are made here when it changed after that.
 */
function useWornSiteTheme() {
	const { data: me } = useMe();
	const worn =
		me === undefined ? undefined : siteThemeOfItem(me?.flair?.siteTheme);
	const own = me?.flair?.siteOwn;
	const served = useRef(own);
	useEffect(() => {
		const current = readLook();
		if (own || worn === undefined || worn === current.siteTheme) {
			return;
		}
		if (worn === null) {
			applyLook({ ...current, siteTheme: null });
			return;
		}
		let gone = false;
		loadSiteThemes()
			.then(() => {
				if (!gone) {
					applyLook({ ...readLook(), siteTheme: worn });
				}
			})
			// The page keeps the look it has; the next one brings the theme.
			.catch(() => undefined);
		return () => {
			gone = true;
		};
	}, [own, worn]);
	useEffect(() => {
		const onPage = own === served.current;
		if (onPage && readLook().siteTheme === OWN_SITE_THEME) {
			return;
		}
		served.current = undefined;
		if (!own) {
			return;
		}
		let gone = false;
		Promise.all([import("@/lib/site-own"), loadSiteThemes()])
			.then(([{ ownSiteStyle }]) => {
				if (!gone) {
					wearOwnSite(ownSiteStyle(own.look));
				}
			})
			// The page keeps the look it has; the next one brings the design.
			.catch(() => undefined);
		return () => {
			gone = true;
		};
	}, [own]);
}

/**
 * Keeps this browser's look in step with the account. It runs when the
 * account's values arrive or change, with the saves still in flight counted
 * in, so a pick made here stays, and goes back when its save is refused.
 */
export function LookSync() {
	const { data: me } = useMe();
	useWornSiteTheme();
	return me ? (
		<>
			<AccountLook />
			<SiteChoiceSync accountId={me.user.id} key={me.user.id} />
		</>
	) : null;
}
