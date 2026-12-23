"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { GuestbookTarget } from "@/components/social/composer";

/**
 * The player whose profile is open (#1552). The plus button sits in the site
 * shell, outside the page: the profile says here that posts written over it
 * go into its guestbook.
 */
let target: GuestbookTarget | null = null;
const listeners = new Set<() => void>();

function setTarget(next: GuestbookTarget | null) {
	target = next;
	for (const listener of listeners) {
		listener();
	}
}

const subscribe = (listener: () => void) => {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};

/** The guestbook the plus button writes in, null for a post of one's own. */
export const useGuestbookTarget = () =>
	useSyncExternalStore(
		subscribe,
		() => target,
		() => null
	);

/** While a profile the viewer may write on is open; `on` false: not this one. */
export function useOfferGuestbook(name: string, steamId: string, on: boolean) {
	useEffect(() => {
		if (!on) {
			return;
		}
		const mine = { name, steamId };
		setTarget(mine);
		return () => {
			// The next profile may have set its own already.
			if (target === mine) {
				setTarget(null);
			}
		};
	}, [name, on, steamId]);
}
