"use client";

// Trying a site theme on (#1784): the whole website in it for a minute, from
// any "Try it" button. The bar that counts down is site-theme-try-bar.tsx.
import type { SiteThemeId } from "@hype/contracts/site-themes";
import { useSyncExternalStore } from "react";

import { showSiteTheme } from "@/hooks/use-look";
import { loadSiteThemes } from "@/lib/load-site-themes";
import { toast } from "@/lib/toast";

export const TRY_MS = 60_000;

interface Trial {
	theme: SiteThemeId;
	/** When it ends (`Date.now()`). */
	until: number;
}

let trial: Trial | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
/** The last press of a "Try it" button: an older one that loads late is over. */
let lastAsked = 0;
const listeners = new Set<() => void>();

function set(next: Trial | null) {
	clearTimeout(timer);
	trial = next;
	showSiteTheme(next?.theme ?? null);
	for (const listener of listeners) {
		listener();
	}
}

/** Back to the look the player has. */
export const stopTry = () => set(null);

/** The page in `theme` for a minute; another one starts its own minute. */
export async function startTry(theme: SiteThemeId) {
	lastAsked += 1;
	const asked = lastAsked;
	try {
		await loadSiteThemes();
	} catch {
		toast.error("The theme did not load. Try again.");
		return;
	}
	if (asked === lastAsked) {
		set({ theme, until: Date.now() + TRY_MS });
		timer = setTimeout(stopTry, TRY_MS);
	}
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** The theme being tried on, if any. */
export const useTrial = () =>
	useSyncExternalStore(
		subscribe,
		() => trial,
		() => null
	);

/** Whole seconds left, never below 0. */
export const secondsLeft = (until: number, now: number) =>
	Math.max(0, Math.ceil((until - now) / 1000));
