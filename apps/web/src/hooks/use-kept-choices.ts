"use client";

import { useEffect, useEffectEvent } from "react";

import { useAccountKey } from "@/hooks/use-account-value";
import { type Keep, keptIn, keptText } from "@/lib/kept-choices";

/** Kept for one account: the next player in this tab gets none of it. */
const KEY = "titan:kept-choices";

/** Remembers what was picked, just before the player leaves for a moment. */
export function useKeepChoices(): (keep: Keep) => void {
	const key = useAccountKey(KEY);
	return (keep) => {
		if (!key) {
			return;
		}
		try {
			sessionStorage.setItem(key, keptText(keep, Date.now()));
		} catch {
			// Storage full or blocked: the way back works, only without the choices.
		}
	};
}

/** The choices kept for `place`, once: a later visit starts fresh. */
function takeChoices(key: string, place: string): object | null {
	try {
		const kept = keptIn(sessionStorage.getItem(key), place, Date.now());
		if (kept) {
			sessionStorage.removeItem(key);
		}
		return kept;
	} catch {
		return null;
	}
}

/**
 * Gives back the choices a player made before they left to get credits or
 * gems (#2057). `restore` runs once, when `ready` and only if something was
 * kept for `place`; it can also open the window the player was in.
 */
export function useKeptChoices<T extends object>(
	place: string | null,
	ready: boolean,
	restore: (choices: Partial<T>) => void
) {
	const key = useAccountKey(KEY);
	const onRestore = useEffectEvent(restore);
	useEffect(() => {
		const kept = key && place && ready ? takeChoices(key, place) : null;
		if (kept) {
			onRestore(kept as Partial<T>);
		}
	}, [key, place, ready]);
}
