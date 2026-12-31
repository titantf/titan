"use client";

// Bookmarked trades, the way TF2 Outpost had them. Signed in they live on the
// account; signed out they are kept in this browser and handed to the account
// the first time the trader signs in.

import { MAX_BOOKMARKS } from "@hype/contracts/tf2-trading";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useSyncExternalStore } from "react";

import { useMe } from "@/hooks/use-me";
import { instantView, useInstantSave } from "@/lib/instant-save";
import { bookmarkIds, importBookmarks, setBookmark } from "@/lib/tf2/trading";

import { tradeError } from "./trade-errors";
import { OUTPOST_KEY } from "./use-trades";

const KEY = "titan:tf2-bookmarks";
const TRADE_ID = /^[a-f\d]{24}$/i;
const NONE: readonly string[] = [];

export const BOOKMARK_IDS_KEY = [...OUTPOST_KEY, "bookmark-ids"] as const;
export const BOOKMARKS_KEY = [...OUTPOST_KEY, "bookmarks"] as const;

const listeners = new Set<() => void>();
let cached: { list: readonly string[]; raw: string | null } = {
	list: NONE,
	raw: null,
};

function readRaw(): string | null {
	try {
		return window.localStorage.getItem(KEY);
	} catch {
		return null;
	}
}

/** The trade ids kept in this browser; anything else in storage is dropped. */
function kept(): readonly string[] {
	const raw = readRaw();
	if (raw !== cached.raw) {
		let list: readonly string[] = NONE;
		try {
			const parsed: unknown = JSON.parse(raw ?? "[]");
			if (Array.isArray(parsed)) {
				list = parsed
					.filter((id): id is string => typeof id === "string")
					.filter((id) => TRADE_ID.test(id))
					.slice(0, MAX_BOOKMARKS);
			}
		} catch {
			// Unreadable storage holds no bookmarks.
		}
		cached = { list, raw };
	}
	return cached.list;
}

function keep(ids: readonly string[]): void {
	try {
		if (ids.length > 0) {
			window.localStorage.setItem(KEY, JSON.stringify(ids));
		} else {
			window.localStorage.removeItem(KEY);
		}
	} catch {
		// A private window keeps nothing; the bookmark lasts until the tab closes.
	}
	for (const listener of listeners) {
		listener();
	}
}

function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	const onStorage = (event: StorageEvent) => {
		if (event.key === KEY) {
			listener();
		}
	};
	window.addEventListener("storage", onStorage);
	return () => {
		listeners.delete(listener);
		window.removeEventListener("storage", onStorage);
	};
}

interface BookmarkChange {
	id: string;
	on: boolean;
}

export interface Bookmarks {
	count: number;
	has: (id: string) => boolean;
	/** The ids, newest first, where they are kept in this browser. */
	local: readonly string[];
	signedIn: boolean;
	toggle: (id: string) => void;
}

export function useBookmarks(): Bookmarks {
	const { data: me } = useMe();
	const signedIn = Boolean(me);
	const client = useQueryClient();
	const local = useSyncExternalStore(subscribe, kept, () => NONE);

	const account = useQuery({
		enabled: signedIn,
		queryFn: bookmarkIds,
		queryKey: BOOKMARK_IDS_KEY,
		staleTime: 60_000,
	});

	// The browser's bookmarks move to the account after sign-in. One try a
	// visit: if it fails they stay in the browser for the next one.
	const handedOver = useRef(false);
	useEffect(() => {
		if (!signedIn || local.length === 0 || handedOver.current) {
			return;
		}
		handedOver.current = true;
		const ids = [...local];
		importBookmarks(ids)
			.then(() => {
				keep([]);
				client.invalidateQueries({ queryKey: BOOKMARK_IDS_KEY });
				client.invalidateQueries({ queryKey: BOOKMARKS_KEY });
			})
			.catch(() => {
				// Kept in the browser; the next visit tries again.
			});
	}, [client, local, signedIn]);

	const change = useInstantSave({
		failed: () => "Your bookmarks were not changed",
		reason: (error) => tradeError(error, "Try again in a moment."),
		refresh: () => {
			client.invalidateQueries({ queryKey: BOOKMARK_IDS_KEY });
			client.invalidateQueries({ queryKey: BOOKMARKS_KEY });
		},
		save: ({ id, on }: BookmarkChange) => setBookmark(id, on),
		scope: BOOKMARK_IDS_KEY,
		views: [
			instantView<{ ids: string[] }, BookmarkChange>({
				queryKey: BOOKMARK_IDS_KEY,
				show: ({ ids: now }, { id, on }) => {
					const rest = now.filter((other) => other !== id);
					return { ids: on ? [id, ...rest] : rest };
				},
			}),
		],
	});

	const ids = signedIn ? (account.data?.ids ?? NONE) : local;
	const has = (id: string) => ids.includes(id);
	const toggle = (id: string) => {
		if (signedIn) {
			change.mutate({ id, on: !has(id) });
			return;
		}
		keep(
			has(id)
				? local.filter((other) => other !== id)
				: [id, ...local].slice(0, MAX_BOOKMARKS)
		);
	};
	return { count: ids.length, has, local, signedIn, toggle };
}
