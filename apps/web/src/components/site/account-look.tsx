"use client";

import { useTheme } from "next-themes";
import { useEffect } from "react";

import { usePlayerSettings } from "@/components/core/use-player-settings";
import { applyLook, readLook } from "@/hooks/use-look";
import { accentFromAccount, depthFromAccount, type Look } from "@/lib/accent";
import {
	modeFromAccount,
	readAccountMode,
	rememberAccountMode,
} from "@/lib/mode";
import { navbarFromAccount, sameNavbar } from "@/lib/navbar";
import { SiteChoiceSync } from "./site-choice-sync";

/** Brings the account's look into this browser. */
function useAccountLook() {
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
}

/**
 * Signed in only: the account's look and its website choices, in this
 * browser. LookSync loads it (look-sync.tsx).
 */
export function AccountLook({ accountId }: { accountId: string }) {
	useAccountLook();
	return <SiteChoiceSync accountId={accountId} key={accountId} />;
}
