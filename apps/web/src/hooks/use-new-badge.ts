"use client";

import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";

import { useMe } from "@/hooks/use-me";
import { accountSeen, showsNewBadge } from "@/lib/new-badges/account";
import type { NewBadgeId } from "@/lib/new-badges/registry";
import { badgesOpenedBy } from "@/lib/new-badges/registry";
import type { SeenStore } from "@/lib/new-badges/store";
import { createSeenStore, SEEN_BADGES_KEY } from "@/lib/new-badges/store";

let store: SeenStore | null = null;

function browserStorage(): Storage | null {
	try {
		return window.localStorage;
	} catch {
		// Storage is blocked: the list holds for this page view only.
		return null;
	}
}

/** This browser's list of seen "New" badges, kept in step across tabs. */
export function seenStore(): SeenStore {
	if (!store) {
		const created = createSeenStore(browserStorage());
		window.addEventListener("storage", (event) => {
			if (event.key === SEEN_BADGES_KEY || event.key === null) {
				created.reload();
			}
		});
		store = created;
	}
	return store;
}

const subscribe = (listener: () => void) => seenStore().subscribe(listener);
/** The server cannot know what this browser has seen (lib/new-badges/prepaint.ts). */
const notSeenOnServer = () => false;

/**
 * Whether the "New" badge `id` shows for this viewer: until they open its
 * section (lib/new-badges/registry.ts), then never again, in this browser
 * and, signed in, on every device.
 */
export function useNewBadge(id: NewBadgeId): boolean {
	const pathname = usePathname();
	const { data: me } = useMe();
	const seenHere = useSyncExternalStore(
		subscribe,
		() => seenStore().has(id),
		notSeenOnServer
	);
	// A page of the badge's own section has opened it: the server's HTML for
	// that page has no badge either, so it does not show and then go.
	const openNow = badgesOpenedBy(pathname).includes(id);
	return showsNewBadge(id, seenHere || openNow, accountSeen(me));
}
