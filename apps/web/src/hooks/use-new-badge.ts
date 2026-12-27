"use client";

import { useSyncExternalStore } from "react";

import { useHydrated } from "@/hooks/use-hydrated";
import { useMe } from "@/hooks/use-me";
import {
	accountSeen,
	hereSince,
	showsNewBadge,
} from "@/lib/new-badges/account";
import { newBadgesAt } from "@/lib/new-badges/registry";
import {
	createSeenStore,
	firstVisit,
	SEEN_BADGES_KEY,
	type SeenStore,
} from "@/lib/new-badges/store";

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

let read: string[] = [];

/**
 * Marks a setting's badge as seen, together with the others that were read in
 * this moment: a page of new settings redraws the menus once.
 */
export function markSeenSoon(id: string) {
	if (read.length === 0) {
		window.setTimeout(() => {
			const ids = read;
			read = [];
			seenStore().mark(ids);
		}, 300);
	}
	read.push(id);
}

const subscribe = (listener: () => void) => seenStore().subscribe(listener);
const NOTHING: readonly string[] = [];
const NONE: ReadonlySet<string> = new Set();

/** The last answer: every row of the menus asks the same question. */
let last: {
	ids: ReadonlySet<string>;
	me: unknown;
	seen: readonly string[];
} | null = null;

function newFor(me: unknown, seen: readonly string[]): ReadonlySet<string> {
	const before = last;
	if (before !== null && before.me === me && before.seen === seen) {
		return before.ids;
	}
	const now = Date.now();
	const start = me === null ? firstVisit(browserStorage(), now) : hereSince(me);
	const account = accountSeen(me);
	const ids =
		start === null
			? NONE
			: new Set(
					newBadgesAt(start, now)
						.map(({ id }) => id)
						.filter((id) => showsNewBadge(id, seen.includes(id), account))
				);
	last = { ids, me, seen };
	return ids;
}

/**
 * The "New" badges that show for this viewer (lib/new-badges/registry.ts):
 * what went live in the last 30 days, after they joined, and what they have
 * not seen in this browser or, signed in, on any device. None in the server's
 * HTML, which cannot know what this browser has seen.
 */
export function useNewBadges(): ReadonlySet<string> {
	const { data: me } = useMe();
	const hydrated = useHydrated();
	const seen = useSyncExternalStore(
		subscribe,
		() => seenStore().list(),
		() => NOTHING
	);
	return hydrated && me !== undefined ? newFor(me, seen) : NONE;
}
