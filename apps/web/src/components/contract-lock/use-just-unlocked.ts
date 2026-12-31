"use client";

import { useCallback, useLayoutEffect, useState } from "react";

import { useIsSample } from "@/components/site/skullet";
import { useAccountKey } from "@/hooks/use-account-value";

import { seenLocked, takeUnlocked } from "./lock-memory";

/**
 * True from the first time a contract is open that this player saw locked,
 * until `stop`: the time to play `LockOpening` over its button. `id` null
 * while the player is unknown.
 */
export function useJustUnlocked(
	id: string | null,
	{ locked, open }: { locked: boolean; open: boolean }
): [playing: boolean, stop: () => void] {
	const sample = useIsSample();
	const key = useAccountKey("titan-locked-contracts");
	const [playing, setPlaying] = useState(false);
	// Before the paint, so the button does not show and then hide again.
	useLayoutEffect(() => {
		if (id === null || key === null || sample) {
			return;
		}
		if (locked) {
			seenLocked(key, id);
		} else if (open && takeUnlocked(key, id)) {
			setPlaying(true);
		}
	}, [id, key, locked, open, sample]);
	const stop = useCallback(() => setPlaying(false), []);
	return [playing && open, stop];
}
