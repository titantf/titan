// Idle mode (#1211): which titan servers it can join and which one PLAY's
// menu and the row in Settings offer. The launcher itself starts and stops TF2 (src-tauri/src/idle.rs).
import type { PickOption } from "@hype/ui/components/option-select";

import type { IdlePhase } from "./game-run";
import type { Server } from "./types";

/** Every live titan server without a password (`can_idle_on` in idle.rs). */
export const canIdleOn = (server: Server): boolean =>
	server.live && !server.state?.locked;

export const idleServers = (servers: readonly Server[] | undefined): Server[] =>
	(servers ?? []).filter(canIdleOn);

const nameOf = (server: Server): string =>
	server.state?.hostname || server.alias || server.address;

/** The picker's rows: the server's name, its map and how full it is. */
export const idleOptions = (servers: readonly Server[]): PickOption[] =>
	servers.map((server) => ({
		label: nameOf(server),
		note: server.state?.mapName
			? `${server.state.mapName} · ${server.state.players}/${server.state.slots}`
			: null,
		value: server.serverId,
	}));

export interface IdleRow {
	id: string;
	/** The map's name, or null while the server doesn't say. */
	map: string | null;
	name: string;
	/** "18/24", or null while the server doesn't say. */
	players: string | null;
}

/** The same servers as rows of PLAY's menu, each part in its own place. */
export const idleRows = (servers: readonly Server[]): IdleRow[] =>
	servers.map((server) => ({
		id: server.serverId,
		map: server.state?.mapName || null,
		name: nameOf(server),
		players: server.state
			? `${server.state.players}/${server.state.slots}`
			: null,
	}));

/** The phases in which TF2 runs but Idle mode isn't sure to work. */
const DOUBTS = {
	noServer: {
		label: "Not on a server",
		why: "TF2 opened in text mode but without the server to join, so you are not idling.",
	},
	plain: {
		label: "Not in text mode",
		why: "TF2 opened without text mode, so you are not idling.",
	},
	unknown: {
		label: "Text mode not checked",
		why: "TF2 is open, but the launcher can't see here whether it got text mode and your server.",
	},
} as const;

/** What to say instead of "Running", or null while there is no doubt. */
export function idleDoubt(
	idle: IdlePhase | null,
	canStop: boolean
): { label: string; note: string } | null {
	if (idle === null || idle === "running" || idle === "starting") {
		return null;
	}
	const { label, why } = DOUBTS[idle];
	const stop = canStop ? "Stop" : "Close";
	const act =
		idle === "unknown"
			? `If a normal game opened, ${stop.toLowerCase()}`
			: stop;
	return { label, note: `${why} ${act} it and start Idle mode again.` };
}

/**
 * The server the row offers: the one picked here, else the last one Idle
 * mode started on, while it can still be joined; else none, so a start
 * never goes somewhere the player didn't choose.
 */
export function idlePick(
	servers: readonly Server[],
	chosen: string | null,
	saved: string | undefined
): Server | null {
	const find = (id: string | null | undefined) =>
		id ? servers.find((server) => server.serverId === id) : undefined;
	return find(chosen) ?? find(saved) ?? null;
}

/** The row's name for the server Idle mode runs on. */
export function idleServerName(
	servers: readonly Server[] | undefined,
	saved: string | undefined
): string | null {
	const server = servers?.find((s) => s.serverId === saved);
	return server ? nameOf(server) : null;
}

/** Why Start can't be pressed now, or null. */
export function idleBlocker(
	running: boolean,
	loading: boolean,
	count: number
): string | null {
	if (running) {
		return "TF2 is running. Close it to start Idle mode.";
	}
	if (loading) {
		return null;
	}
	return count === 0 ? "No Titan server can be joined right now." : null;
}
