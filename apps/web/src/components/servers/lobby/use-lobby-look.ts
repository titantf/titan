"use client";

import { useEffect, useState } from "react";

import type { TfClass } from "@/lib/class-avatar";
import type { LobbyLook, LobbyTeam, LookPick } from "./lobby-look";
import {
	LOOK_STORAGE_KEY,
	lobbyLook,
	parseSavedLooks,
	savePick,
} from "./lobby-look";

/**
 * The lobby figure's look and its two switches (class, team). A signed-in
 * player's pick is kept on this device per player (`titan.lobby.look`); a
 * signed-out visitor can still try classes, for this visit. While the player
 * is in game, `live` (their class and team there) wins and the switches step
 * aside.
 */
export function useLobbyLook({
	steamId,
	live,
	fallback,
}: {
	steamId: string | null;
	live: LookPick | null;
	fallback: TfClass;
}): {
	look: LobbyLook;
	setClass: (tfClass: TfClass) => void;
	setTeam: (team: LobbyTeam) => void;
} {
	const [saved, setSaved] = useState<LookPick | null>(null);

	useEffect(() => {
		if (!steamId) {
			setSaved(null);
			return;
		}
		try {
			const all = parseSavedLooks(
				window.localStorage.getItem(LOOK_STORAGE_KEY)
			);
			setSaved(all[steamId] ?? null);
		} catch {
			// storage is off: the stock look stays
		}
	}, [steamId]);

	const look = lobbyLook({ fallback, live, saved });
	const pick = (next: LookPick) => {
		setSaved(next);
		if (!steamId) {
			return;
		}
		try {
			const raw = window.localStorage.getItem(LOOK_STORAGE_KEY);
			window.localStorage.setItem(
				LOOK_STORAGE_KEY,
				savePick(raw, steamId, next)
			);
		} catch {
			// storage is off: the pick holds for this visit
		}
	};
	return {
		look,
		setClass: (tfClass) => pick({ class: tfClass, team: look.team }),
		setTeam: (team) => pick({ class: look.class, team }),
	};
}
