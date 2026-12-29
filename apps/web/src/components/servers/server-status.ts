/**
 * What one server is doing right now, in a word a player reads at a glance:
 * the tag on its cover card and in the lobby's play panel. Every state has a
 * word, so nothing depends on colour alone. Pure (bun-tested in
 * shelves-model.test.ts).
 */
import { seedingTarget } from "@hype/contracts/servers-limits";
import { serverPlaceCode } from "@hype/game-contract/server-places";

import type { Row } from "./browser-model";
import type { ServerState, ServerView } from "./types";

export type StatusKind =
	| "down"
	| "locked"
	| "full"
	| "almostFull"
	| "seeding"
	| "live"
	| "empty";

export interface ServerStatus {
	kind: StatusKind;
	/** "Almost full", "3 more to start". */
	label: string;
	/** Seats free now, the ones kept for Titan+ too (0 when full, locked or down). */
	open: number;
}

/** From this share of seats taken a server counts as almost full. */
export const ALMOST_FULL_SHARE = 0.75;

/** People on a server and people joining it: the seats taken. */
export const seated = (row: Pick<Row, "connecting" | "humans">): number =>
	row.humans + row.connecting;

/** Every seat is taken, by a player or by one who is joining. */
export const isFull = (
	state: Pick<ServerState, "connecting" | "players" | "slots">
): boolean =>
	state.slots > 0 && state.players + state.connecting >= state.slots;

/** What a server's Join says instead while it cannot let the player in. */
export type NoWayIn = "Down" | "Full";

/**
 * Why Join would fail now, or null: Join stays. A player who is on the full
 * server has a seat there (the way back after a crash). `statusKnown` false:
 * no state means unknown, not down, and the player may still try.
 */
export function noWayIn(
	server: Pick<ServerView, "players" | "state">,
	{
		statusKnown,
		steamId,
	}: { statusKnown: boolean; steamId: string | null | undefined }
): NoWayIn | null {
	if (!server.state) {
		return statusKnown ? "Down" : null;
	}
	const here = server.players.some((player) => player.steamId === steamId);
	return isFull(server.state) && !here ? "Full" : null;
}

/** Why a server's own page lists no player. */
export function nobodyText(
	state: Pick<ServerState, "players"> | null,
	statusKnown: boolean
): string {
	if (!state) {
		return statusKnown
			? "This server is offline."
			: "The status of this server is not known right now.";
	}
	return state.players > 0
		? "No registered players on this server right now."
		: "Nobody is on this server right now.";
}

/** Free seats when all of them are kept for Titan+ and staff (#1479), else 0. */
export function plusSeats(
	row: Pick<Row, "connecting" | "humans" | "server" | "slots">
): number {
	const free = Math.max(0, row.slots - seated(row));
	return free <= (row.server.state?.reserved ?? 0) ? free : 0;
}

/** "Last 2 for Titan+" when nobody else can take a seat on the server, else null. */
export function plusNote(server: ServerView): string | null {
	const { state } = server;
	const kept = state
		? plusSeats({
				connecting: state.connecting,
				humans: state.players,
				server,
				slots: state.slots,
			})
		: 0;
	return kept > 0 ? `Last ${kept} for Titan+` : null;
}

/** The server answers: it is up, whatever is on it. */
export const isOnline = (row: Pick<Row, "occupancy">): boolean =>
	row.occupancy !== "offline";

/** Players a seeding server still needs before it starts properly (at least 1). */
export function playersToStart(row: Row): number {
	const { state, tags } = row.server;
	return Math.max(1, seedingTarget(state?.map ?? "", tags) - row.humans);
}

export function isAlmostFull(row: Row): boolean {
	return (
		row.occupancy === "open" &&
		row.slots > 0 &&
		seated(row) / row.slots >= ALMOST_FULL_SHARE
	);
}

/** Seeding with people on it: the "Needs players" shelf. */
export function needsPlayers(row: Row): boolean {
	return (
		row.occupancy === "open" &&
		Boolean(row.server.state?.seeding) &&
		!row.server.state?.locked &&
		row.humans > 0
	);
}

/**
 * Two more facts a card shows on hover or focus: where it is, then what is
 * going on (the wave, the seeding bonus, people joining, bots).
 */
export function cardFacts(row: Row): string[] {
	const s = row.server.state;
	// Where the machine runs, "Virginia, VA"; just the code when the map has no
	// name for it, so no word shows twice.
	const place = serverPlaceCode(row.server);
	const label = row.location?.label;
	const facts = [label && label !== place ? `${label}, ${place}` : place];
	if (s && s.totalWaves > 0) {
		facts.push(`Wave ${s.currentWave} of ${s.totalWaves}`);
	} else if (s?.seeding) {
		facts.push("+50% XP while it fills");
	} else if (row.connecting > 0) {
		facts.push(`${row.connecting} joining`);
	} else if (row.bots > 0) {
		facts.push(row.bots === 1 ? "1 bot" : `${row.bots} bots`);
	}
	return facts;
}

export function statusOf(row: Row): ServerStatus {
	const open = Math.max(0, row.slots - seated(row));
	if (row.occupancy === "offline") {
		return { kind: "down", label: "Restarting or down", open: 0 };
	}
	if (row.server.state?.locked) {
		return { kind: "locked", label: "Locked", open: 0 };
	}
	if (row.occupancy === "full") {
		return { kind: "full", label: "Full", open: 0 };
	}
	if (plusSeats(row) > 0) {
		return { kind: "almostFull", label: "Titan+ seats left", open };
	}
	if (isAlmostFull(row)) {
		return {
			kind: "almostFull",
			label: open === 1 ? "1 seat left" : `${open} seats left`,
			open,
		};
	}
	if (needsPlayers(row)) {
		return {
			kind: "seeding",
			label: `${playersToStart(row)} more to start`,
			open,
		};
	}
	if (row.humans > 0 || row.connecting > 0) {
		return { kind: "live", label: "Live", open };
	}
	return { kind: "empty", label: "Empty", open };
}
