// The launcher's menus as the player arranged them (lib/nav-layout.ts): kept in localStorage the
// moment it changes, like the theme, and synced with the account when the
// player is signed in (`get_nav_layout` / `save_nav_layout`, which call
// `/api/me/nav-layout`). While the API answers 404 (the route isn't deployed
// yet) the layout stays local, with no error.
import type { NavLayout } from "@hype/contracts/nav-layout";
import { useEffect, useSyncExternalStore } from "react";

import { newerLayout, parseNavLayout } from "./nav-layout";
import { useAccount } from "./queries";
import { call } from "./tauri";
import { latestOnly } from "./write-guard";

export const NAV_LAYOUT_KEY = "nav-layout:launcher";

function load(): NavLayout | null {
	try {
		const raw = localStorage.getItem(NAV_LAYOUT_KEY);
		return raw ? parseNavLayout(JSON.parse(raw)) : null;
	} catch {
		return null;
	}
}

let layout: NavLayout | null = typeof window === "undefined" ? null : load();
let customising = false;
const listeners = new Set<() => void>();

function notify() {
	for (const listener of listeners) {
		listener();
	}
}

function store(next: NavLayout | null) {
	layout = next;
	try {
		if (next) {
			localStorage.setItem(NAV_LAYOUT_KEY, JSON.stringify(next));
		} else {
			localStorage.removeItem(NAV_LAYOUT_KEY);
		}
	} catch {
		// Storage full or off: the layout still applies until the app closes.
	}
	notify();
}

/** "absent" once the API answered 404: no more calls this session. */
let remote: "absent" | "off" | "on" = "off";
let pushTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * One save at a time, newest layout only (#804): the API stamps each PUT
 * with its own save time, so two saves that overlapped could land in the
 * wrong order and leave an older layout on the account.
 */
const sendLayout = latestOnly(async (next: NavLayout) => {
	if (remote !== "on") {
		return;
	}
	try {
		const result = await call("save_nav_layout", { layout: next });
		if (!result.deployed) {
			remote = "absent";
		}
	} catch {
		// Offline: the local copy is newer, so the next sign-in or start pushes it.
	}
});

function push(): Promise<void> {
	if (remote !== "on" || !layout) {
		return Promise.resolve();
	}
	return sendLayout(layout);
}

/** A Customise edit: saved here at once, sent to the account shortly after. */
export function saveNavLayout(next: NavLayout) {
	store(next);
	clearTimeout(pushTimer);
	pushTimer = setTimeout(push, 600);
}

/**
 * Back to the default menus: an empty layout with its time, saved like any
 * other edit. Clearing it instead would let an older copy on another PC win
 * the next sync and undo the reset.
 */
export const resetNavLayout = () =>
	saveNavLayout({
		sections: [],
		updatedAt: new Date().toISOString(),
		version: 1,
	});

/** Takes the account's copy or sends ours, whichever was saved last. */
async function pull() {
	try {
		const result = await call("get_nav_layout");
		if (!result.deployed) {
			remote = "absent";
			return;
		}
		remote = "on";
		const account = parseNavLayout(result.launcher);
		const winner = newerLayout(layout, account);
		if (winner === "remote") {
			store(account);
		} else if (winner === "local") {
			await push();
		}
	} catch {
		// Offline or signed out meanwhile: stay local, try again next time.
	}
}

/** Mount once: syncs with the account whenever a player signs in. */
export function useNavLayoutSync() {
	const signedIn = Boolean(useAccount().data);
	useEffect(() => {
		if (!signedIn) {
			if (remote === "on") {
				remote = "off";
			}
			return;
		}
		if (remote === "off") {
			pull();
		}
	}, [signedIn]);
}

const subscribe = (listener: () => void) => {
	listeners.add(listener);
	return () => listeners.delete(listener);
};

export const useNavLayout = () => useSyncExternalStore(subscribe, () => layout);

export const useCustomising = () =>
	useSyncExternalStore(subscribe, () => customising);

/** Customise mode in the sidebar (from an item's menu or Settings). */
export function setCustomising(on: boolean) {
	customising = on;
	notify();
}
