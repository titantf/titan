"use client";

// The loadouts this browser has shared, filmed or opened from a link,
// newest first, so Easy SFM can put any of them back on a merc. Each is kept
// as its link's query string and read back through readLoadout, so a stored
// one is checked like any link. Nothing leaves the device.

import { useSyncExternalStore } from "react";
import type { LoadoutLink } from "./loadout-link";
import { readLoadout, writeLoadout } from "./loadout-link";

const KEY = "titan:tf2-recent-loadouts";
const MAX_RECENT = 12;
const NONE: readonly LoadoutLink[] = [];

const listeners = new Set<() => void>();
let cached: { list: readonly LoadoutLink[]; raw: string | null } = {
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

function stored(): string[] {
	try {
		const parsed: unknown = JSON.parse(readRaw() ?? "[]");
		return Array.isArray(parsed)
			? parsed.filter((entry): entry is string => typeof entry === "string")
			: [];
	} catch {
		return [];
	}
}

function snapshot(): readonly LoadoutLink[] {
	const raw = readRaw();
	if (raw !== cached.raw) {
		const list = stored()
			.map((query) => readLoadout(query))
			.filter((link): link is LoadoutLink => link !== null);
		cached = { list, raw };
	}
	return cached.list;
}

function write(queries: readonly string[]): void {
	try {
		window.localStorage.setItem(KEY, JSON.stringify(queries));
	} catch {
		// Private windows and full storage keep nothing; the link still works.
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

/** Keeps a loadout at the top of the list. A stock merc with no name adds
 * nothing worth picking again, so it is left out. */
export function rememberLoadout(link: LoadoutLink): void {
	if (!(link.kit || link.name)) {
		return;
	}
	const query = writeLoadout(link);
	write(
		[query, ...stored().filter((entry) => entry !== query)].slice(0, MAX_RECENT)
	);
}

export function forgetLoadout(link: LoadoutLink): void {
	const query = writeLoadout(link);
	write(stored().filter((entry) => entry !== query));
}

/** The loadouts this browser keeps, newest first; none on the server. */
export function useRecentLoadouts(): readonly LoadoutLink[] {
	return useSyncExternalStore(subscribe, snapshot, () => NONE);
}

/** Two loadouts that are the same link. */
export function sameLoadout(a: LoadoutLink | null, b: LoadoutLink): boolean {
	return a !== null && writeLoadout(a) === writeLoadout(b);
}
