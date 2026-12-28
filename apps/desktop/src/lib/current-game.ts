// Where the player's TF2 is (#1319): on a server (titan.tf's or any other), in
// the menus, or not known. src-tauri/src/current_game.rs asks; only the player
// sees it.
import { useQuery } from "@tanstack/react-query";

import { pollEvery, useActivity } from "./activity";
import { useTf2Open } from "./game-run";
import { keys } from "./keys";
import { playedServer } from "./servers";
import { call } from "./tauri";
import type { Account, Server } from "./types";

export interface CurrentGame {
	/** Null in the menus, or when Steam hides it. */
	address: string | null;
	map: string | null;
	name: string | null;
	state: "menu" | "server" | "unknown";
}

/** Joining, leaving and a new map show within seconds. */
const ASK_EVERY = 5000;

/**
 * Undefined while TF2 is closed, before the first answer and when titan.tf
 * can't be reached. Not asked behind the game: nobody sees it there, and the
 * launcher asks again the moment it is back in front (activity.ts).
 */
export function useCurrentGame(): CurrentGame | undefined {
	const open = useTf2Open();
	const refetchInterval = pollEvery(useActivity(), ASK_EVERY, false);
	const game = useQuery({
		enabled: open,
		queryFn: () => call("current_game"),
		queryKey: keys.currentGame,
		refetchInterval,
		retry: false,
		staleTime: 0,
	});
	return open && !game.isError ? game.data : undefined;
}

/** The line on the account card. */
export interface GameLine {
	map?: string;
	/** On a server: "Playing on" and this. Else `text` says where. */
	server?: string;
	/** The server's page on titan.tf, for one of its own. */
	serverId?: string;
	text?: string;
}

/**
 * TF2's own place when it is known, else the game session titan.tf last told
 * about (`Account.playing`, #758): TF2 may run on another PC.
 */
export function gameLine(
	game: CurrentGame | undefined,
	playing: Account["playing"],
	servers: readonly Server[] | undefined
): GameLine | null {
	if (game?.state === "menu") {
		return { text: "In TF2's menus, not on a server" };
	}
	if (game?.state === "unknown") {
		return { text: "TF2 is open. Steam doesn't show which server you're on." };
	}
	const at =
		game ??
		(playing
			? {
					address: playing.address,
					map: null,
					name: playing.country
						? `[${playing.country}] ${playing.server}`
						: playing.server,
				}
			: null);
	if (!at) {
		return null;
	}
	const listed = playedServer(servers, at.address ?? "");
	const server = at.name || at.address;
	if (!server) {
		return { text: "On a server. Steam doesn't show which one." };
	}
	// The server's own answer is newer than the list, which has the nicer name.
	const listedMap = listed?.state?.map;
	const map =
		at.map && at.map !== listedMap
			? at.map
			: listed?.state?.mapName || listedMap;
	return {
		...(map ? { map } : {}),
		server,
		...(listed ? { serverId: listed.serverId } : {}),
	};
}
