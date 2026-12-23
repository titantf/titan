// Idle mode (#1211): which titan servers it can join and which one PLAY's
// menu and the row in Settings offer. The launcher itself starts and stops TF2 (src-tauri/src/idle.rs).
import type { PickOption } from "@hype/ui/components/option-select";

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
