// Server usage tables of the statistics dashboard and the moderator research
// tab (mass disconnects). Reads the servers package's connect/disconnect logs,
// game-server registry and heartbeat pings. A server staff switched off in the
// registry (`enabled: false`) is left out of every table, its history too.
import type {
	DisconnectCluster,
	DisconnectRow,
	ServerSessionRow,
	ServerUsageRow,
	StatisticsData,
} from "@hype/contracts/stats";
import {
	GameServerModel,
	ServerConnectModel,
	ServerDisconnectModel,
} from "@hype/db";
import { inTurn } from "../../lib/in-turn";
import { liveRows } from "../servers/live-state/read";
import {
	clusterDisconnects,
	MASS_DISCONNECT_LIMIT,
	MASS_DISCONNECT_REASON,
	MASS_DISCONNECT_WINDOW_SECONDS,
	WINDOWS,
} from "./formulas";
import { SECONDS_TO_HOURS, since } from "./statistics-series";

/**
 * The newest name a server of a group had, as `name.name`. A server that could
 * not read its name yet sends its address instead: that is no name.
 */
const NEWEST_NAME = {
	$max: {
		$cond: [
			{ $in: [{ $ifNull: ["$server", ""] }, ["", "$ip"]] },
			null,
			{ at: "$createdAt", name: "$server" },
		],
	},
};
type NewestName = { at: Date; name: string } | null;

/** Connects per server address in the window. */
function sessionsPerServer(windowSeconds: number | null) {
	return ServerConnectModel.aggregate<{
		_id: string;
		n: number;
		name: NewestName;
	}>([
		{ $match: since("createdAt", windowSeconds) },
		{ $group: { _id: "$ip", n: { $sum: 1 }, name: NEWEST_NAME } },
	]);
}

/** Seconds played per server address in the window (disconnect session time). */
function playtimePerServer(windowSeconds: number | null) {
	return ServerDisconnectModel.aggregate<{ _id: string; s: number }>([
		{ $match: since("createdAt", windowSeconds) },
		{ $group: { _id: "$ip", s: { $sum: "$sessionTime" } } },
	]);
}

/** Sessions and playtime per server address. */
async function serverUsage(
	windowSeconds: number | null
): Promise<ServerUsageRow[]> {
	const [sessions, playtimeRows] = await inTurn([
		() => sessionsPerServer(windowSeconds),
		() => playtimePerServer(windowSeconds),
	]);
	const playtime = new Map(playtimeRows.map((r) => [String(r._id), r.s]));
	return sessions
		.map((r) => ({
			ip: String(r._id ?? ""),
			playtimeHours:
				Math.round(
					((playtime.get(String(r._id)) ?? 0) / SECONDS_TO_HOURS) * 10
				) / 10,
			server: r.name?.name || r._id || "Unknown",
			sessions: r.n,
		}))
		.sort((a, b) => b.sessions - a.sessions);
}

const SESSION_WINDOWS = {
	"1M": WINDOWS["1M"],
	"1w": WINDOWS["1w"],
	"1y": WINDOWS["1y"],
	"24h": WINDOWS["24h"],
	all: null,
} as const;
type SessionWindow = keyof typeof SESSION_WINDOWS;
const SESSION_WINDOW_KEYS = Object.keys(SESSION_WINDOWS) as SessionWindow[];

const emptyWindows = (): ServerSessionRow["windows"] =>
	Object.fromEntries(
		SESSION_WINDOW_KEYS.map((w) => [
			w,
			{ avgSeconds: 0, seconds: 0, sessions: 0 },
		])
	) as ServerSessionRow["windows"];

/**
 * The registry's filter for a server the tables may show: every row but the
 * ones staff switched off (`enabled: false`). A row without the field counts
 * as on, as in the staff registry (toGameServerDto).
 */
const SHOWN_SERVERS = { enabled: { $ne: false } };

/** Addresses of the servers staff switched off in the registry. */
async function disabledAddresses(): Promise<Set<string>> {
	const rows = await GameServerModel.find({ enabled: false })
		.select({ address: 1 })
		.lean<{ address: string }[]>();
	return new Set(rows.map((r) => r.address));
}

/** Registered game servers with the live hostname (servers that are up). */
async function registeredServers(): Promise<
	{ country: string; ip: string; live: string | null }[]
> {
	const [nodes, pings] = await Promise.all([
		GameServerModel.find(SHOWN_SERVERS)
			.select({ address: 1, countryId: 1 })
			.lean<{ _id: unknown; address: string; countryId?: string }[]>(),
		liveRows(),
	]);
	const live = new Map(pings.map((p) => [String(p.serverId), p.hostname]));
	return nodes.map((n) => ({
		country: n.countryId ?? "",
		ip: n.address,
		live: live.get(String(n._id)) ?? null,
	}));
}

/** Per-server session counts / playtime for each window, plus live state. */
async function serverSessionTable(): Promise<ServerSessionRow[]> {
	const [perWindowRows, nodes] = await Promise.all([
		inTurn(
			SESSION_WINDOW_KEYS.map((w) => async () => {
				const rows = await ServerDisconnectModel.aggregate<{
					_id: string;
					avg: number;
					n: number;
					name: NewestName;
					s: number;
				}>([
					{ $match: since("createdAt", SESSION_WINDOWS[w]) },
					{
						$group: {
							_id: "$ip",
							avg: { $avg: "$sessionTime" },
							n: { $sum: 1 },
							name: NEWEST_NAME,
							s: { $sum: "$sessionTime" },
						},
					},
				]);
				return [w, rows] as const;
			})
		),
		registeredServers(),
	]);
	const rows = new Map<string, ServerSessionRow>();
	for (const n of nodes) {
		rows.set(n.ip, {
			country: n.country,
			gamemode: n.live ?? "",
			ip: n.ip,
			live: n.live !== null,
			name: n.live ?? n.ip,
			windows: emptyWindows(),
		});
	}
	for (const [w, list] of perWindowRows) {
		for (const r of list) {
			const key = String(r._id ?? "");
			const row = rows.get(key) ?? {
				country: "",
				gamemode: "",
				ip: key,
				live: false,
				name: key,
				windows: emptyWindows(),
			};
			row.windows[w] = {
				avgSeconds: Math.round(r.avg ?? 0),
				seconds: r.s ?? 0,
				sessions: r.n,
			};
			if (!row.live && r.name) {
				row.name = r.name.name;
			}
			rows.set(key, row);
		}
	}
	return [...rows.values()].sort(
		(a, b) => b.windows.all.sessions - a.windows.all.sessions
	);
}

export async function servers(): Promise<
	NonNullable<StatisticsData["servers"]>
> {
	const [all, month, table, disabled] = await inTurn([
		() => serverUsage(null),
		() => serverUsage(WINDOWS["1M"]),
		serverSessionTable,
		disabledAddresses,
	]);
	const shown = <T extends { ip: string }>(rows: T[]): T[] =>
		rows.filter((r) => !disabled.has(r.ip));
	const joined = new Map(all.map(({ ip, server }) => [ip, server]));
	const tabled = table.map((row) =>
		row.name === row.ip ? { ...row, name: joined.get(row.ip) ?? row.ip } : row
	);
	const names = new Map(tabled.map(({ ip, name }) => [ip, name]));
	// A join has the name of its day: all tables say what the server is called now.
	const named = (usage: ServerUsageRow[]): ServerUsageRow[] =>
		shown(usage).map((row) => ({
			...row,
			server: names.get(row.ip) ?? row.server,
		}));
	return { all: named(all), month: named(month), table: shown(tabled) };
}

/* -------------------------------- research -------------------------------- */

/**
 * Mass-disconnect clusters of the last 24 h (tools/test.php + research tab).
 * Moderator-only in the new site (legacy exposed it unauthenticated).
 */
export async function disconnectClusters(): Promise<DisconnectCluster[]> {
	const docs = await ServerDisconnectModel.find({
		reason: MASS_DISCONNECT_REASON,
		...since("createdAt", MASS_DISCONNECT_WINDOW_SECONDS),
	})
		.sort({ createdAt: -1 })
		.limit(MASS_DISCONNECT_LIMIT)
		.select({
			createdAt: 1,
			hostname: 1,
			ip: 1,
			map: 1,
			server: 1,
			sessionTime: 1,
		})
		.lean();
	const rows: DisconnectRow[] = docs.reverse().map((d) => ({
		at: new Date(d.createdAt).toISOString(),
		id: String(d._id),
		ip: d.ip ?? "",
		map: d.map ?? "",
		server: d.server || d.hostname || "",
		sessionTime: d.sessionTime ?? 0,
	}));
	return clusterDisconnects(rows);
}
