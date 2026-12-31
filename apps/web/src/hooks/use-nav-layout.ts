"use client";

import { type NavLayout, navLayoutPath } from "@hype/contracts/nav-layout";
import {
	createContext,
	useCallback,
	useContext,
	useSyncExternalStore,
} from "react";

import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import {
	editTime,
	NAV_COOKIE,
	NAV_COOKIE_MAX_AGE,
	parseNav,
	type SavedNav,
	serializeNav,
} from "@/lib/nav-layout";
import { toast } from "@/lib/toast";

/** Drags come in quick succession: the account gets the last one. */
const PUSH_DELAY_MS = 600;

const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};
const notify = () => {
	for (const listener of listeners) {
		listener();
	}
};

/** undefined: the cookie has not been read yet. */
let saved: SavedNav | null | undefined;

function cookieValue(): string | undefined {
	const pair = document.cookie
		.split("; ")
		.find((part) => part.startsWith(`${NAV_COOKIE}=`));
	return pair?.slice(NAV_COOKIE.length + 1);
}

/** The sidebar layout in this browser now (outside React). */
export function readNav(): SavedNav | null {
	if (saved === undefined) {
		saved = parseNav(cookieValue());
	}
	return saved;
}

/** Puts a layout in place at once, here and in the cookie. */
export function writeNav(next: SavedNav | null) {
	saved = next;
	// biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is not in every supported browser yet.
	document.cookie = `${NAV_COOKIE}=${next ? serializeNav(next) : ""}; path=/; max-age=${next ? NAV_COOKIE_MAX_AGE : 0}; samesite=lax`;
	notify();
}

/** Another tab may have changed the menu: takes over what the cookie says. */
export function rereadNav() {
	const value = cookieValue();
	const before = readNav();
	if ((value ?? "") !== (before ? serializeNav(before) : "")) {
		saved = parseNav(value);
		notify();
	}
}

/** The cookie as the server read it, for the first HTML and hydration. */
export const InitialNav = createContext<SavedNav | null>(null);

/** The saved layout, or null for the default sidebar. */
export function useNav(): SavedNav | null {
	const initial = useContext(InitialNav);
	return useSyncExternalStore(subscribe, readNav, () => initial);
}

/** Sends this browser's layout to `owner`'s account. */
export async function pushNav(owner: string): Promise<void> {
	const sent = readNav()?.layout;
	if (!sent) {
		return;
	}
	try {
		const stored = await api.put<NavLayout>(navLayoutPath("web"), sent);
		// Changed again meanwhile: that edit has its own push.
		if (readNav()?.layout === sent) {
			writeNav({ layout: stored, owner });
		}
	} catch {
		toast.error(
			"Your menu is saved on this device, but not on your account yet. It is sent again the next time you open Titan."
		);
	}
}

let pushTimer: ReturnType<typeof setTimeout> | undefined;

/** Applies a Customise edit: here at once, on the account shortly after. */
export function useEditNav() {
	const { data: me } = useMe();
	const owner = me?.user.id ?? null;
	return useCallback(
		(
			edit: (layout: NavLayout | null, now: Date) => NavLayout | null
		): boolean => {
			const before = readNav()?.layout ?? null;
			const next = edit(before, editTime(before));
			if (!next || next === before) {
				return false;
			}
			writeNav({ layout: next, owner });
			if (owner) {
				clearTimeout(pushTimer);
				pushTimer = setTimeout(() => pushNav(owner), PUSH_DELAY_MS);
			}
			return true;
		},
		[owner]
	);
}

let customising = false;
let opener: HTMLElement | null = null;

/** Whether the sidebar (on a phone: its sheet) is in Customise mode. */
export const useCustomising = () =>
	useSyncExternalStore(
		subscribe,
		() => customising,
		() => false
	);

/** `from`: the button that opens it, which gets the focus back on Done. */
export function openCustomise(from?: HTMLElement) {
	opener = from ?? null;
	customising = true;
	notify();
}

export function closeCustomise() {
	customising = false;
	notify();
	// Once the menu is back: what opened it, or the menu at the rail's foot. A
	// phone has no rail: there it is the bottom bar's menu button.
	requestAnimationFrame(() => {
		const menu =
			document.querySelector<HTMLElement>(".rail [data-rail-menu]") ??
			document.querySelector<HTMLElement>("[data-phone-menu]");
		(opener?.isConnected ? opener : menu)?.focus({ preventScroll: true });
		opener = null;
	});
}
