/**
 * Test fixtures of the server list: a server as `GET /api/servers` sends it,
 * a live player on it, and ping readings. Tests only (browser-model, modes,
 * shelves, lobby).
 */
import type { PingReading } from "@/lib/ping/use-pings";

import type { LivePlayer, ServerView } from "./types";

export const point = (code: string) =>
	`https://${code.toLowerCase()}.ping.titan.tf/`;

export interface ServerOptions extends Partial<ServerView> {
	code?: string;
	connecting?: number;
	locked?: boolean;
	map?: string;
	mission?: string;
	name?: string;
	offline?: boolean;
	people?: number;
	reserved?: number;
	seeding?: boolean;
	slots?: number;
}

/** Server `n` in Singapore with 24 slots, nobody on it, on cp_dustbowl. */
export function server(n: number, over: ServerOptions = {}): ServerView {
	const code = over.code ?? "SG";
	const {
		connecting,
		locked,
		map,
		mission,
		name,
		offline,
		people,
		reserved,
		seeding,
		slots,
		...rest
	} = over;
	return {
		address: `${code.toLowerCase()}${n}.example:27015`,
		alias: "",
		connectUrl: `steam://connect/${code.toLowerCase()}${n}.example:27015`,
		countryId: code,
		dailyRaid: false,
		featured: false,
		flagId: code.toLowerCase(),
		host: "",
		id: String(n),
		lastHeartbeatAt: null,
		live: !offline,
		nodeId: "",
		pingUrl: point(code),
		players: [],
		playlist: null,
		region: "SEA",
		revision: 0,
		serverId: String(n).padStart(24, "0"),
		state: offline
			? null
			: {
					bots: 0,
					connecting: connecting ?? 0,
					currentWave: 0,
					gameVersion: "",
					hostname: name ?? `Server ${n}`,
					hostnameRaw: "",
					locked: Boolean(locked),
					map: map ?? "cp_dustbowl",
					mapName: "Dustbowl",
					mapSince: null,
					mission: mission ?? "",
					missionName: "",
					nextMap: null,
					pingId: "",
					players: people ?? 0,
					pluginVersion: "",
					reserved: reserved ?? 0,
					seeding: Boolean(seeding),
					slots: slots ?? 24,
					smVersion: "",
					status: "",
					totalWaves: 0,
				},
		tags: [],
		updatedAt: null,
		...rest,
	};
}

/** A player on a server: Soldier on RED unless told otherwise. */
export function player(
	steamId: string,
	over: Partial<LivePlayer> = {}
): LivePlayer {
	return {
		avatar: "",
		className: "soldier",
		country: null,
		level: 1,
		name: `Player ${steamId}`,
		plus: false,
		profileId: null,
		sessionMinutes: 10,
		steamId,
		team: "red",
		...over,
	};
}

/** The server numbers of rows, in order: what most order tests compare. */
export const ids = (rows: readonly { server: Pick<ServerView, "id"> }[]) =>
	rows.map((r) => r.server.id);

export const ok = (ms: number): PingReading => ({
	at: 1,
	jitter: 0,
	ms,
	samples: 5,
	status: "ok",
});

/** Readings by place code ("SG"), keyed the way the page keys them. */
export const readings = (entries: Record<string, PingReading>) =>
	new Map(Object.entries(entries).map(([code, r]) => [point(code), r]));
