"use client";

import { useCallback, useEffect } from "react";

import { useSaveSettings, useSettings } from "@/components/core/use-settings";
import { applyLook, useLook } from "@/hooks/use-look";
import { useMe } from "@/hooks/use-me";
import type { Accent, Look } from "@/lib/accent";
import {
	accentFromAccount,
	accentToAccount,
	depthFromAccount,
	parseAccent,
} from "@/lib/accent";
import type { NavbarChoice } from "@/lib/navbar";
import {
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
	const c = data?.customization;
	const theme = c?.theme;
	const dark = c?.dark;
	const boxed = c?.boxed;
	const navbar = c?.navbar;
	const intensity = c?.intensity;
	const inverseNavbar = c?.inverseNavbar;
	useEffect(() => {
		if (theme === undefined || dark === undefined || boxed === undefined) {
			return;
		}
		const { dataset } = document.documentElement;
		const current: Look = {
			accent: parseAccent(dataset.accent),
			boxed: "boxed" in dataset,
			depth: dataset.depth === "dim" ? "dim" : "black",
			flairOthers: dataset.flairOthers !== "off",
			navbar: parseNavbarValue(dataset.navbar, "navbarInverse" in dataset),
			quiet: "quiet" in dataset,
		};
		// Quiet and the flair switch are not on the account yet: this
		// browser's choice stays.
		const next: Look = {
			accent: accentFromAccount(theme),
			boxed,
			depth: depthFromAccount(dark) ?? current.depth,
			flairOthers: current.flairOthers,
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
			next.boxed !== current.boxed ||
			next.depth !== current.depth ||
			!sameNavbar(next.navbar, current.navbar)
		) {
			applyLook(next);
		}
	}, [theme, dark, boxed, navbar, intensity, inverseNavbar]);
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
