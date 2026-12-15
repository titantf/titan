/**
 * The lobby stage, as plain decisions: which servers the featured carousel
 * pages through, which one the stage shows after a pick, who stands on the
 * flanks, where the signed-in player is playing right now, and the backdrop
 * when nothing is online. Pure (bun-tested in lobby-model.test.ts).
 */
import { gradeInfo } from "@/lib/ping/grade";

import {
	NO_FILTERS,
	type Place,
	type Row,
	regionIdOf,
	visibleRows,
} from "../browser-model";
import { MODES, type ModeKey } from "../modes";
import { isOnline, seated } from "../server-status";
import type { BrowserSection, LivePlayer, ServerView } from "../types";
import { regionPlace } from "../utils";

/** Servers the featured carousel holds at most. */
export const MAX_FEATURED = 5;

/** Party slots beside the player's own figure: two on each side. */
export const FLANK_SLOTS = 4;

/**
 * The carousel: the servers staff feature, then the ones running today's
 * daily raid, then the busiest (most people, then ping, then name). Only
 * servers that are up; at most MAX_FEATURED.
 */
export function featuredRows(rows: readonly Row[]): Row[] {
	const busiest = visibleRows(rows.filter(isOnline), {
		...NO_FILTERS,
		sort: "players",
	});
	const rank = (row: Row) => {
		if (row.server.featured) {
			return 0;
		}
		return row.server.dailyRaid ? 1 : 2;
	};
	// Array.prototype.sort is stable: inside a rank the busiest order stays.
	return busiest.sort((a, b) => rank(a) - rank(b)).slice(0, MAX_FEATURED);
}

/**
 * What the stage pages through once a player picked a card below: the
 * picked server leads when the carousel does not hold it already (the deck
 * keeps its size), and the stage stops on it. `at` is where it sits.
 */
export function stageDeck(
	featured: readonly Row[],
	picked: Row | null
): { at: number; rows: Row[] } {
	if (!picked) {
		return { at: 0, rows: [...featured] };
	}
	const index = featured.findIndex(
		(r) => r.server.serverId === picked.server.serverId
	);
	if (index >= 0) {
		return { at: index, rows: [...featured] };
	}
	return {
		at: 0,
		rows: [picked, ...featured.slice(0, MAX_FEATURED - 1)],
	};
}

/** Where the signed-in player is in game right now, if anywhere. */
export function findSelf(
	servers: readonly ServerView[],
	steamId: string | null | undefined
): { player: LivePlayer; server: ServerView } | null {
	if (!steamId) {
		return null;
	}
	for (const server of servers) {
		const player = server.players.find((p) => p.steamId === steamId);
		if (player) {
			return { player, server };
		}
	}
	return null;
}

/**
 * The four party slots around the player's figure, inner left, inner right,
 * outer left, outer right: the people on the server the stage shows, the ones
 * in a team before spectators, the longest there first. Never the player
 * themself. A slot nobody fills is null (an open slot).
 */
export function flankSlots(
	server: ServerView | null,
	selfSteamId: string | null | undefined
): (LivePlayer | null)[] {
	const people = (server?.players ?? [])
		.filter((p) => p.steamId !== selfSteamId)
		.sort(
			(a, b) =>
				Number(a.team === "spectator") - Number(b.team === "spectator") ||
				b.sessionMinutes - a.sessionMinutes ||
				a.name.localeCompare(b.name)
		);
	return Array.from({ length: FLANK_SLOTS }, (_, i) => people[i] ?? null);
}

/** Which side and depth a flank slot stands at (see `flankSlots`). */
export const flankPlace = (index: number) => ({
	outer: index >= 2,
	side: index % 2 === 0 ? ("left" as const) : ("right" as const),
});

/**
 * The mode whose cover backs the stage when nothing is online: the mode most
 * of Titan's registered servers run, Classic when there are none.
 */
export function topMode(rows: readonly Row[]): ModeKey {
	const counts = new Map<ModeKey, number>();
	for (const row of rows) {
		counts.set(row.mode.key, (counts.get(row.mode.key) ?? 0) + 1);
	}
	let top: ModeKey = "classic";
	let most = 0;
	// MODES order breaks a tie, so the answer never depends on the list order.
	for (const mode of MODES) {
		const n = counts.get(mode.key) ?? 0;
		if (n > most) {
			top = mode.key;
			most = n;
		}
	}
	return top;
}

/**
 * The stage's ping line, from the places nearest first (`places()`): "Your
 * connection to Singapore is great, 38 ms." Null until a place is timed.
 */
export function connectionSentence(nearest: readonly Place[]): string | null {
	const [place] = nearest;
	if (place?.ping.state !== "ok") {
		return null;
	}
	const word = gradeInfo(place.ping.grade).label.toLowerCase();
	return `Your connection to ${place.location.label} is ${word}, ${place.ping.ms} ms.`;
}

/**
 * The servers the page is about: the legacy region pages (/servers/asia)
 * keep their region, "dev" the servers behind the newest game version (the
 * API's "dev" section), and a place picked on the globe narrows to it.
 */
export function scopeRows(
	rows: readonly Row[],
	{
		region,
		sections,
		place,
	}: {
		region: string;
		sections: readonly BrowserSection[];
		place: string;
	}
): Row[] {
	const dev =
		region === "dev"
			? new Set(sections.find((s) => s.key === "dev")?.serverIds ?? [])
			: null;
	const regionId = regionIdOf(region);
	return rows.filter(
		(row) =>
			(!dev || dev.has(row.server.serverId)) &&
			(!regionId || row.server.region === regionId) &&
			(!place || row.server.countryId === place)
	);
}

/** Players and servers that are up, for the stage's live numbers. */
export function liveCounts(rows: readonly Row[]): {
	players: number;
	servers: number;
} {
	const up = rows.filter(isOnline);
	return {
		players: up.reduce((n, r) => n + seated(r), 0),
		servers: up.length,
	};
}

/** Why the page has no server to show (no one in scope is up). */
export interface NoServer {
	/** Servers that are up outside the region page's region. */
	elsewhere: number;
	/** What is true, as one line. */
	line: string;
	/** The status check runs, so a server without a state really is down. */
	statusKnown: boolean;
}

/**
 * What to say when no server in scope is up. "No server is up" is only true
 * for all of Titan; a region page speaks for its region, and when the status
 * check stopped nobody knows.
 */
export function noServer(
	rows: readonly Row[],
	{ region, statusKnown }: { region: string; statusKnown: boolean }
): NoServer {
	const elsewhere = region === "" ? 0 : liveCounts(rows).servers;
	const place = regionPlace(region);
	let line = "No server is up right now";
	if (!statusKnown) {
		line = "Server status is not updating right now";
	} else if (region === "dev") {
		line = "No server on an older game version is up right now";
	} else if (place) {
		line = `No server is up in ${place} right now`;
	}
	return { elsewhere, line, statusKnown };
}
