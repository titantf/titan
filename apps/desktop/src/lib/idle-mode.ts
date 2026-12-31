// Idle mode (#1211): which titan servers it can join and which one PLAY's
// menu and the row in Settings offer. The launcher itself starts and stops TF2 (src-tauri/src/idle.rs).
import type { PickOption } from "@hype/ui/components/option-select";

import type { AutoRun, IdlePhase } from "./game-run";
import { freeSeats, onlyPlusSeats } from "./home";
import type { Server } from "./types";

/** The pick that lets titan.tf name the server (#1691; `PICK` in idle/auto.rs). */
export const AUTO = "auto";

/** The Auto row's second line; it needs an account, for the XP. */
export const autoNote = (signedIn: boolean): string =>
	signedIn
		? "Goes where players are needed, for extra XP"
		: "Sign in to use it";

/** Why Auto has the player where they are. */
const AUTO_REASONS: Record<AutoRun["reason"], string> = {
	helping: "This server still needs players.",
	hourlyLimit: "Auto moved you enough for this hour, so you stay here for now.",
	launcher: "You stay here for now.",
	minStay: "Auto keeps you here a while before it moves you again.",
	needed: "This server needs players most.",
	noBetterServer: "No other server needs players more right now.",
	noServer: "No other server can be joined right now.",
	notMoved: "TF2 couldn't be moved. Auto tries again in a minute.",
	off: "Auto is switched off right now, so you stay here.",
	offline: "Titan can't be reached. Auto asks again in a minute.",
	playing: "You are playing, so Auto leaves you here.",
	roundRunning: "Auto can move you after this round.",
	signedOut: "You are signed out, so Auto can't move you.",
};

/** Auto's lines under "Running on …": the extra XP there, then the reason. */
export function autoLines({ boost, reason }: AutoRun): string[] {
	const why = AUTO_REASONS[reason];
	if (!boost) {
		return [why];
	}
	const { activePlayers, endsAtPlayers, percent } = boost;
	return [
		percent > 0
			? `+${percent}% Time Played XP until ${endsAtPlayers} people play here (${activePlayers} now).`
			: "You got all of today's extra XP.",
		why,
	];
}

/** Every live titan server without a password (`can_idle_on` in idle.rs). */
export const canIdleOn = (server: Server): boolean =>
	server.live && !server.state?.locked;

interface NoSeat {
	/** On the server's row. */
	label: string;
	why: string;
}

const FULL: NoSeat = { label: "Full", why: "The server is full now." };
const ONLY_PLUS: NoSeat = {
	label: "Titan+ seats left",
	why: "Only Titan+ seats are left there now.",
};

/**
 * Why the player gets no seat, by Home's rule (#4289; `is_full` in
 * idle/seats.rs), or null. `plus`: Titan+ or staff. A server that doesn't say
 * is not full.
 */
function noSeat(server: Server, plus: boolean): NoSeat | null {
	if (!server.state?.slots) {
		return null;
	}
	if (freeSeats(server) <= 0) {
		return FULL;
	}
	return !plus && onlyPlusSeats(server) ? ONLY_PLUS : null;
}

/** TF2 that is `open` may be on that server already, so its row stays. */
const blocked = (server: Server, open: boolean, plus: boolean) =>
	open ? null : noSeat(server, plus);

export const idleServers = (servers: readonly Server[] | undefined): Server[] =>
	(servers ?? []).filter(canIdleOn);

const nameOf = (server: Server): string =>
	server.state?.hostname || server.alias || server.address;

/** "Upward · 18/24", then why it can't be picked. */
function noteOf({ state }: Server, shut: NoSeat | null): string | null {
	if (!state?.mapName) {
		return shut?.label ?? null;
	}
	const note = `${state.mapName} · ${state.players}/${state.slots}`;
	return shut ? `${note} · ${shut.label}` : note;
}

/** The picker's rows: Auto, then each server's name, its map and how full it is. */
export const idleOptions = (
	servers: readonly Server[],
	signedIn: boolean,
	open = false,
	plus = true
): PickOption[] => [
	{
		disabled: !signedIn,
		label: "Auto",
		note: autoNote(signedIn),
		value: AUTO,
	},
	...servers.map((server) => {
		const shut = blocked(server, open, plus);
		return {
			disabled: shut !== null,
			label: nameOf(server),
			note: noteOf(server, shut),
			value: server.serverId,
		};
	}),
];

export interface IdleRow {
	/** Why it can't be picked ("Full"), or null while it can. */
	full: string | null;
	id: string;
	/** The map's name, or null while the server doesn't say. */
	map: string | null;
	name: string;
	/** "18/24", or null while the server doesn't say. */
	players: string | null;
}

/** The same servers as rows of PLAY's menu, each part in its own place. */
export const idleRows = (
	servers: readonly Server[],
	open = false,
	plus = true
): IdleRow[] =>
	servers.map((server) => ({
		full: blocked(server, open, plus)?.label ?? null,
		id: server.serverId,
		map: server.state?.mapName || null,
		name: nameOf(server),
		players: server.state
			? `${server.state.players}/${server.state.slots}`
			: null,
	}));

/** The phases in which Idle mode doesn't work, or isn't sure to. */
const DOUBTS = {
	late: {
		label: "Waiting for Steam",
		why: "TF2 hasn't started yet. Check Steam for a message.",
	},
	left: {
		label: "No longer on a server",
		why: "TF2 left the server, so you are not idling.",
	},
	noServer: {
		label: "Not on a server",
		why: "TF2 opened without the server to join, so you are not idling.",
	},
	notJoined: {
		label: "Not on a server yet",
		why: "TF2 is open, but it hasn't joined the server.",
	},
	unknown: {
		label: "Server not checked",
		why: "TF2 is open, but the launcher can't see here whether it got your server.",
	},
} as const;

export interface IdleDoubt {
	label: string;
	note: string;
	/** Start works from here, as "Try again". */
	retry: boolean;
}

/** What the server list says about a server that wasn't joined. */
function whyNot(server: Server | undefined, plus: boolean): string | null {
	if (!server) {
		return null;
	}
	if (!server.live) {
		return "The server is offline now.";
	}
	if (server.state?.locked) {
		return "The server has a password now.";
	}
	return noSeat(server, plus)?.why ?? null;
}

/**
 * What to say instead of "Running", or null while there is no doubt.
 * `server`: the one Idle mode was sent to, for a better reason.
 */
export function idleDoubt(
	idle: IdlePhase | null,
	canStop: boolean,
	server?: Server,
	plus = true
): IdleDoubt | null {
	if (idle === null || !(idle in DOUBTS)) {
		return null;
	}
	const { label, why } = DOUBTS[idle as keyof typeof DOUBTS];
	if (idle === "unknown") {
		const stop = canStop ? "stop" : "close";
		return {
			label,
			note: `${why} If a normal game opened, ${stop} it and start Idle mode again.`,
			retry: false,
		};
	}
	if (idle === "late") {
		return { label, note: `${why} You can also try again.`, retry: true };
	}
	if (!canStop) {
		return {
			label,
			note: `${why} Close it and start Idle mode again.`,
			retry: false,
		};
	}
	const reason = idle === "noServer" ? null : whyNot(server, plus);
	return {
		label,
		note: reason
			? `${why} ${reason} Pick another one.`
			: `${why} Try again, or pick another server.`,
		retry: true,
	};
}

/**
 * The server the row offers: the one picked here, else the last one Idle
 * mode started on, while it can still be joined; else none, so a start
 * never goes somewhere the player didn't choose. Auto counts as such a pick
 * while the player is signed in and a server can be joined. A server without
 * a seat for the player counts only for a TF2 that is `open`.
 */
export function idlePick(
	servers: readonly Server[],
	chosen: string | null,
	saved: string | undefined,
	signedIn: boolean,
	open = false,
	plus = true
): string | null {
	const can = (id: string | null | undefined) =>
		id === AUTO
			? signedIn && servers.length > 0
			: servers.some(
					(server) => server.serverId === id && !blocked(server, open, plus)
				);
	return [chosen, saved].find(can) ?? null;
}

/** The row's name for the server Idle mode runs on; Auto knows its own. */
export function idleServerName(
	servers: readonly Server[] | undefined,
	saved: string | undefined,
	auto: AutoRun | null
): string | null {
	if (auto) {
		return auto.server.name;
	}
	const server = servers?.find((s) => s.serverId === saved);
	return server ? nameOf(server) : null;
}

/** Under Start while TF2 is open already. */
export const TAKE_OVER =
	"TF2 is open. Idle mode joins with it and minimizes it. Stop then leaves TF2 open.";

/** Why Start can't be pressed now, or null. `running`: TF2 that the launcher can't minimize. */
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
