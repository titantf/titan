// What the Home page picks (issue #570), pure and unit tested: the servers it
// lists, the one "Join best server" dials and the picture it opens on.
import { seedingTarget } from "@hype/contracts/servers-limits";

import { seasonOn } from "./season";
import { isFavoriteIn, playedServer } from "./servers";
import type { FavoriteServer, Server } from "./types";

const players = (server: Server) => server.state?.players ?? 0;

/** Seats nobody is on or loading into. */
export const freeSeats = ({ state }: Server) =>
	state ? state.slots - state.players - (state.connecting ?? 0) : 0;

/** Live, not password locked and with a free seat. */
export const isJoinable = (server: Server) =>
	server.live &&
	server.state !== null &&
	!server.state.locked &&
	freeSeats(server) > 0;

/** Only the seats kept for Titan+ and staff are free: others are sent away. */
export const onlyPlusSeats = (server: Server) =>
	freeSeats(server) <= (server.state?.reserved ?? 0);

/**
 * What a row says about the seats (#4822). Players who are loading have a seat
 * too. "open" also when the server gives no numbers.
 */
export function seatsLeft(server: Server): "full" | "open" | "plus" {
	if (!server.state || server.state.slots <= 0) {
		return "open";
	}
	if (freeSeats(server) <= 0) {
		return "full";
	}
	return onlyPlusSeats(server) ? "plus" : "open";
}

/**
 * The servers of `shown` worth waiting for others on (#1922): empty or nearly
 * empty (fewer players than the map needs to get going), open to everybody,
 * and not the one being played on.
 */
export function quietServers(
	shown: readonly Server[],
	playingOn: string | null | undefined
): Server[] {
	const mine = playedServer(shown, playingOn ?? "");
	return shown.filter(
		(server) =>
			server !== mine &&
			isJoinable(server) &&
			players(server) < seedingTarget(server.state?.map ?? "", server.tags)
	);
}

/** Live servers for the Home list: favourites first, then the busiest. */
export function topServers(
	servers: readonly Server[],
	favorites: readonly FavoriteServer[],
	count = 5
): Server[] {
	return servers
		.filter((server) => server.live && server.state)
		.sort(
			(a, b) =>
				Number(isFavoriteIn(favorites, b)) -
					Number(isFavoriteIn(favorites, a)) || players(b) - players(a)
		)
		.slice(0, count);
}

/**
 * Where "Join best server" goes: the joinable server with the most players,
 * a favourite winning a tie. One with only Titan+ seats left comes after every
 * server that is open to everybody, and only for a member (`plus`): the server
 * turns others away. Null when no server has a seat for this player.
 */
export function bestServer(
	servers: readonly Server[],
	favorites: readonly FavoriteServer[],
	plus: boolean
): Server | null {
	const joinable = servers.filter(isJoinable);
	const open = joinable.filter((server) => !onlyPlusSeats(server));
	let best: Server | null = null;
	for (const server of open.length > 0 || !plus ? open : joinable) {
		if (
			!best ||
			players(server) > players(best) ||
			(players(server) === players(best) &&
				isFavoriteIn(favorites, server) &&
				!isFavoriteIn(favorites, best))
		) {
			best = server;
		}
	}
	return best;
}

/** The header picture: the hand-picked wide group shot, else the first. */
export const HERO_SCENE = "veterans";
/** The header picture while the title bar's season is Halloween (#133). */
export const HALLOWEEN_SCENE = "halloween";

export function heroScene<T extends { file: string }>(
	scenes: readonly T[],
	now: Date = new Date()
): T | null {
	const file = seasonOn(now)?.id === "halloween" ? HALLOWEEN_SCENE : HERO_SCENE;
	return scenes.find((s) => s.file === file) ?? scenes[0] ?? null;
}

export interface DiskShare {
	bytes: number;
	key: string;
	name: string;
	/** Share of all installed bytes, 0 to 1. */
	part: number;
}

/** Installed packs by size on disk, biggest first, for the stacked bar. */
export function diskShares(
	packs: readonly {
		key: string;
		local: { size: number } | null;
		name: string;
	}[]
): DiskShare[] {
	const installed = packs.filter((p) => p.local && p.local.size > 0);
	const total = installed.reduce((sum, p) => sum + (p.local?.size ?? 0), 0);
	return installed
		.map((p) => ({
			bytes: p.local?.size ?? 0,
			key: p.key,
			name: p.name,
			part: total > 0 ? (p.local?.size ?? 0) / total : 0,
		}))
		.sort((a, b) => b.bytes - a.bytes);
}

/** "4 / 24" as a share for the players bar, 0 to 1. */
export const fillOf = (count: number, slots: number) =>
	slots > 0 ? Math.min(1, Math.max(0, count / slots)) : 0;
