"use client";

import { useTheme } from "next-themes";
import { useCallback, useEffect } from "react";

import { useSaveSettings, useSettings } from "@/components/core/use-settings";
import { applyLook, readLook, useLook } from "@/hooks/use-look";
import { useMe } from "@/hooks/use-me";
import {
	type Accent,
	accentFromAccount,
	accentToAccount,
	depthFromAccount,
	type Look,
	parseAccent,
	parseDepth,
} from "@/lib/accent";
import {
	modeFromAccount,
	readAccountMode,
	rememberAccountMode,
} from "@/lib/mode";
import {
	type NavbarChoice,
	navbarFromAccount,
	navbarToAccount,
	parseNavbarValue,
	sameNavbar,
} from "@/lib/navbar";

/**
 * Picks an accent: at once in this browser, and on the account when signed in,
 * so it follows the player to every device.
 */
export function useSetAccent() {
	const { data: me } = useMe();
	const { setLook } = useLook();
	const save = useSaveSettings("customization", { silent: true });
	const { mutate } = save;
	const signedIn = Boolean(me);
	const setAccent = useCallback(
		(accent: Accent) => {
			setLook({ accent });
			if (signedIn) {
				mutate({ theme: accentToAccount(accent) });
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
	const save = useSaveSettings("customization", { silent: true });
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
	const { data } = useSettings();
	const { setTheme } = useTheme();
	const c = data?.customization;
	const theme = c?.theme;
	const dark = c?.dark;
	const fullWidth = c?.fullWidth;
	const navbar = c?.navbar;
	const intensity = c?.intensity;
	const inverseNavbar = c?.inverseNavbar;
	// The Appearance mode (theme and depth) follows the account when it was
	// changed on another device. A pick made here is remembered first
	// (hooks/use-mode.ts), so its own save never comes back over this
	// browser's sun and moon toggle. The first time a browser sees the
	// account, only Classic Titan is brought in: it needs the dark theme to
	// show at all, and every older mode keeps working as it did.
	useEffect(() => {
		if (dark === undefined) {
			return;
		}
		const seen = readAccountMode();
		if (seen === dark) {
			return;
		}
		rememberAccountMode(dark);
		const mode = modeFromAccount(dark);
		if (!mode || (seen === null && mode.id !== "classic")) {
			return;
		}
		setTheme(mode.theme);
		const current = readLook();
		if (current.depth !== mode.depth) {
			applyLook({ ...current, depth: mode.depth });
		}
	}, [dark, setTheme]);
	useEffect(() => {
		if (theme === undefined || dark === undefined || fullWidth === undefined) {
			return;
		}
		const { dataset } = document.documentElement;
		const current: Look = {
			accent: parseAccent(dataset.accent),
			depth: parseDepth(dataset.depth),
			flairOthers: dataset.flairOthers !== "off",
			fullWidth: "fullWidth" in dataset,
			navbar: parseNavbarValue(dataset.navbar, "navbarInverse" in dataset),
			quiet: "quiet" in dataset,
		};
		// Quiet and the flair switch are not on the account yet: this
		// browser's choice stays.
		const next: Look = {
			accent: accentFromAccount(theme),
			depth: depthFromAccount(dark) ?? current.depth,
			flairOthers: current.flairOthers,
			fullWidth,
			navbar:
				navbar === undefined
					? current.navbar
					: navbarFromAccount({
							intensity: intensity ?? 0,
							inverseNavbar: inverseNavbar ?? false,
							navbar,
						}),
			quiet: current.quiet,
		};
		if (
			next.accent !== current.accent ||
			next.fullWidth !== current.fullWidth ||
			next.depth !== current.depth ||
			!sameNavbar(next.navbar, current.navbar)
		) {
			applyLook(next);
		}
	}, [theme, dark, fullWidth, navbar, intensity, inverseNavbar]);
	return null;
}

/**
 * Keeps this browser's look in step with the account. It runs when the
 * account's values arrive or change, not on every local pick, so a pick made
 * here is never undone while its save is in flight.
 */
export function LookSync() {
	const { data: me } = useMe();
	return me ? <AccountLook /> : null;
}
