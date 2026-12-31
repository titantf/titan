// The launcher's menus as the player arranged them (lib/nav-layout.ts): kept in localStorage the
// moment it changes, like the theme, and synced with the account when the
// player is signed in (`get_nav_layout` / `save_nav_layout`, which call
// `/api/me/nav-layout`). While the API answers 404 (the route isn't deployed
// yet) the layout stays local, with no error. The account it belongs to is
// kept beside it, so it never goes to another player's account.
import type { NavLayout } from "@hype/contracts/nav-layout";
import { useCallback, useEffect, useSyncExternalStore } from "react";

import { useBackOnline } from "./connection";
import type { SavedNav } from "./nav-layout";
import { parseNavLayout, parseSavedNav, settleNav } from "./nav-layout";
import { useAccount } from "./queries";
import { call } from "./tauri";
import { latestOnly } from "./write-guard";

export const NAV_LAYOUT_KEY = "nav-layout:launcher";

function load(): SavedNav | null {
	try {
		const raw = localStorage.getItem(NAV_LAYOUT_KEY);
		return raw ? parseSavedNav(JSON.parse(raw)) : null;
	} catch {
		return null;
	}
}

let saved: SavedNav | null = typeof window === "undefined" ? null : load();
/** The signed-in player's id. */
let account: string | null = null;
let customising = false;
const listeners = new Set<() => void>();

function notify() {
	for (const listener of listeners) {
		listener();
	}
}

function store(next: SavedNav | null) {
	saved = next;
	try {
		if (next) {
			// One flat object: an older launcher still reads the layout from it.
			localStorage.setItem(
				NAV_LAYOUT_KEY,
				JSON.stringify({ ...next.layout, owner: next.owner })
			);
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
 * wrong order and leave an older layout on the account. One that waited while
 * another player signed in is dropped.
 */
const sendLayout = latestOnly(async ({ layout, owner }: SavedNav) => {
	if (remote !== "on" || owner !== account) {
		return;
	}
	try {
		const result = await call("save_nav_layout", { layout });
		if (!result.deployed) {
			remote = "absent";
		} else if (saved?.layout === layout) {
			// A layout made signed out is this account's from now on.
			store({ layout, owner });
		}
	} catch {
		// Offline: the local copy is newer, so the next pull pushes it (sign-in, start, back online).
	}
});

function push(): Promise<void> {
	if (remote !== "on" || !saved) {
		return Promise.resolve();
	}
	return sendLayout({ layout: saved.layout, owner: account });
}

/** A Customise edit: saved here at once, sent to the account shortly after. */
export function saveNavLayout(next: NavLayout) {
	store({ layout: next, owner: account });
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

/** Takes the account's copy or sends ours, see `settleNav`. */
async function pull(owner: string) {
	try {
		const result = await call("get_nav_layout");
		if (owner !== account) {
			return;
		}
		if (!result.deployed) {
			remote = "absent";
			return;
		}
		remote = "on";
		const theirs = parseNavLayout(result.launcher);
		const next = settleNav(saved, theirs, owner);
		if (next === "take") {
			store(theirs && { layout: theirs, owner });
		} else if (next === "push") {
			await push();
		} else if (saved) {
			// The same layout, maybe saved by an older launcher: now with its owner.
			store({ layout: saved.layout, owner });
		}
	} catch {
		// Offline or signed out meanwhile: stay local, try again once back online.
	}
}

/**
 * Mount once: syncs with the account whenever a player signs in, and again once
 * titan.tf is back, as a start or an edit without it left the two apart.
 */
export function useNavLayoutSync() {
	const owner = useAccount().data?.user.id ?? null;
	useEffect(() => {
		account = owner;
		if (remote === "on") {
			remote = "off";
		}
		if (owner && remote === "off") {
			pull(owner);
		}
	}, [owner]);
	const again = useCallback(() => {
		if (owner && remote !== "absent") {
			pull(owner);
		}
	}, [owner]);
	useBackOnline(again);
}

const subscribe = (listener: () => void) => {
	listeners.add(listener);
	return () => listeners.delete(listener);
};

export const useNavLayout = () =>
	useSyncExternalStore(subscribe, () => saved?.layout ?? null);

export const useCustomising = () =>
	useSyncExternalStore(subscribe, () => customising);

/** Customise mode in the sidebar (from an item's menu or Settings). */
export function setCustomising(on: boolean) {
	customising = on;
	notify();
}
