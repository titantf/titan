/**
 * The server browser's list logic: which servers show, in what order, and
 * what a ping reading means for a row, a place and a region. Pure
 * (bun-tested); the components only draw what this returns.
 */
import { pingTarget } from "@hype/contracts/servers-limits";

import type { LauncherPings } from "@/lib/launcher-pings";
import {
	gradePing,
	PING_MISSES_BEFORE_DOWN,
	type PingGrade,
} from "@/lib/ping/grade";
import { regionPingPoint } from "@/lib/ping/regions";
import type { PingReading, PingReadings } from "@/lib/ping/use-pings";

import { launcherPing } from "./launcher-ping";
import { locationOf, type ServerLocation } from "./locations";
import { type Mode, modeOf } from "./modes";
import { plusSeats } from "./server-status";
import type { ServerView } from "./types";
import { REGIONS } from "./utils";

export type SortKey = "best" | "ping" | "players" | "name";

export const SORTS: readonly { key: SortKey; label: string }[] = [
	{ key: "best", label: "Best for you" },
	{ key: "ping", label: "Lowest ping" },
	{ key: "players", label: "Most players" },
	{ key: "name", label: "Name" },
];

/** open: people on it and room for more. quiet: nobody on it yet. */
export type Occupancy = "open" | "quiet" | "full" | "offline";

export type Kind =
	| "featured"
	| "new"
	| "dailyraid"
	| "highperformance"
	| "machineattacks"
	| "mvm"
	| "idle"
	| "afk";

export const KINDS: readonly { key: Kind; label: string }[] = [
	{ key: "featured", label: "Featured" },
	{ key: "new", label: "New" },
	{ key: "dailyraid", label: "Daily raid" },
	{ key: "highperformance", label: "High performance" },
	{ key: "machineattacks", label: "Machine Attacks" },
	{ key: "mvm", label: "Mann vs Machine" },
	{ key: "idle", label: "Idle" },
	{ key: "afk", label: "Chill zone" },
];

/**
 * Where a reading was timed to. Absent: the server's own machine. Set: the
 * ping point of its cloud region (lib/ping/regions.ts), named for the tooltip.
 * `launcher`: Titan Launcher timed the game server itself with the game's own
 * query (A2S) from the player's PC (#942), so no ping point was needed.
 */
interface PingVia {
	launcher?: true;
	regionPlace?: string;
}

/** What the page knows about one server's ping right now. */
export type RowPing =
	/** No ping point for the server or its region: nothing to time. */
	| { state: "none" }
	| ({ state: "measuring" } & PingVia)
	/** `blocked`: the browser or an extension refused the request (#942). */
	| ({ state: "failed" | "blocked" } & PingVia)
	| ({
			at: number;
			grade: PingGrade;
			jitter: number;
			ms: number;
			/**
			 * The latest tries got no answer; this is the last good reading,
			 * kept a while instead of an error (#942).
			 */
			missed?: true;
			/** A newer reading is on its way; this is the one before it. */
			refreshing: boolean;
			state: "ok";
	  } & PingVia);

/**
 * What the browser times for a server: its own ping point when an admin set
 * one, else its region's (#942). Null only for a region with no ping point.
 */
export function pingPointOf(
	server: Pick<ServerView, "pingUrl" | "region">
): { regionPlace?: string; target: string } | null {
	const own = pingTarget(server.pingUrl);
	if (own) {
		return { target: own };
	}
	const region = regionPingPoint(server.region);
	return region ? { regionPlace: region.place, target: region.target } : null;
}

export interface Row {
	bots: number;
	connecting: number;
	humans: number;
	kinds: readonly Kind[];
	location: ServerLocation | null;
	/** The game mode it runs (modes.ts). */
	mode: Mode;
	occupancy: Occupancy;
	ping: RowPing;
	server: ServerView;
	slots: number;
	target: string | null;
}

export interface Filters {
	/** Only the player's favourite servers (signed in). */
	favorites: boolean;
	hasPlayers: boolean;
	hasRoom: boolean;
	kind: Kind | "";
	/** A place on the map (`countryId`), or "" for every place. */
	place: string;
	query: string;
	/** Region id (SEA, EU, ...) or "" for all. */
	region: string;
	sort: SortKey;
}

export const NO_FILTERS: Filters = {
	favorites: false,
	hasPlayers: false,
	hasRoom: false,
	kind: "",
	place: "",
	query: "",
	region: "",
	sort: "best",
};

const WHITESPACE = /\s+/;

const hasTag = (s: ServerView, tag: string) =>
	s.tags.some((t) => t.toLowerCase().includes(tag));

function kindsOf(s: ServerView): Kind[] {
	const kinds: Kind[] = [];
	if (s.featured) {
		kinds.push("featured");
	}
	if (hasTag(s, "new")) {
		kinds.push("new");
	}
	if (s.dailyRaid) {
		kinds.push("dailyraid");
	}
	for (const tag of [
		"highperformance",
		"machineattacks",
		"mvm",
		"idle",
		"afk",
	] as const) {
		if (hasTag(s, tag)) {
			kinds.push(tag);
		}
	}
	return kinds;
}

function occupancyOf(s: ServerView): Occupancy {
	const st = s.state;
	if (!st) {
		return "offline";
	}
	if (st.slots > 0 && st.players + st.connecting >= st.slots) {
		return "full";
	}
	return st.players > 0 || st.connecting > 0 ? "open" : "quiet";
}

export function readPing(
	target: string | null,
	readings: PingReadings,
	regionPlace?: string
): RowPing {
	if (!target) {
		return { state: "none" };
	}
	const via: PingVia = regionPlace ? { regionPlace } : {};
	const r: PingReading | undefined = readings.get(target);
	if (!r) {
		return { state: "measuring", ...via };
	}
	if (r.status === "blocked") {
		return { state: "blocked", ...via };
	}
	const value = r.status === "ok" ? r : r.last;
	if (!value) {
		// a miss or two is retried behind skeleton bars; only a ping point that
		// keeps missing says so (#942)
		let misses = 0;
		if (r.status === "failed") {
			misses = r.fails ?? PING_MISSES_BEFORE_DOWN;
		} else if (r.status === "measuring") {
			misses = r.fails ?? 0;
		}
		return {
			state: misses >= PING_MISSES_BEFORE_DOWN ? "failed" : "measuring",
			...via,
		};
	}
	const missed =
		r.status === "failed" || (r.status === "measuring" && (r.fails ?? 0) > 0);
	return {
		...via,
		at: value.at,
		grade: gradePing(value.ms),
		jitter: value.jitter,
		ms: value.ms,
		...(missed ? { missed: true as const } : {}),
		refreshing: r.status === "measuring",
		state: "ok",
	};
}

/**
 * Every timed server came back with no number: the browser blocks the test
 * or the network drops it. The list then says so once, above the rows,
 * instead of the same words on every row (#942). Null while any server has a
 * number or is still being timed, or when fewer than two servers are timed.
 */
export function pingOutage(rows: readonly Row[]): "blocked" | "failed" | null {
	let blocked = 0;
	let failed = 0;
	for (const row of rows) {
		const { state } = row.ping;
		if (state === "blocked") {
			blocked += 1;
		} else if (state === "failed") {
			failed += 1;
		} else if (state !== "none") {
			return null;
		}
	}
	if (blocked + failed < 2) {
		return null;
	}
	return blocked >= failed ? "blocked" : "failed";
}

/** Region slug of the URL (/servers/asia) to the region id servers carry. */
export const regionIdOf = (slug: string): string =>
	REGIONS.find((r) => r.slug === slug && r.slug !== "")?.id ?? "";

/**
 * The list's rows. `launcher`: pings Titan Launcher handed the page when it
 * shows this page in its window; they win over the browser's, being the game's
 * own ping from the player's PC.
 */
export function toRows(
	servers: readonly ServerView[],
	readings: PingReadings,
	launcher: LauncherPings | null = null
): Row[] {
	return servers.map((server) => {
		const point = pingPointOf(server);
		const target = point?.target ?? null;
		const st = server.state;
		return {
			bots: st?.bots ?? 0,
			connecting: st?.connecting ?? 0,
			humans: st?.players ?? 0,
			kinds: kindsOf(server),
			location: locationOf(server.countryId),
			mode: modeOf(server),
			occupancy: occupancyOf(server),
			ping:
				launcherPing(launcher, server.address) ??
				readPing(target, readings, point?.regionPlace),
			server,
			slots: st?.slots ?? 0,
			target,
		};
	});
}

/** Every ping point of the list, once. */
export function pingTargets(servers: readonly ServerView[]): string[] {
	const out = new Set<string>();
	for (const s of servers) {
		const point = pingPointOf(s);
		if (point) {
			out.add(point.target);
		}
	}
	return [...out];
}

const msOf = (row: Row) =>
	row.ping.state === "ok" ? row.ping.ms : Number.POSITIVE_INFINITY;

const GRADE_RANK: Record<PingGrade, number> = {
	fair: 2,
	good: 1,
	great: 0,
	high: 3,
};
/** Unknown ping sits between "playable" and "high": not hidden, not promoted. */
const UNKNOWN_RANK = 2.5;
const gradeRank = (row: Row) =>
	row.ping.state === "ok" ? GRADE_RANK[row.ping.grade] : UNKNOWN_RANK;

const OCCUPANCY_RANK: Record<Occupancy, number> = {
	full: 2,
	offline: 3,
	open: 0,
	quiet: 1,
};
/** Only Titan+ seats left (#1479): after an empty server, before a full one. */
const PLUS_ONLY_RANK = 1.5;
const roomRank = (row: Row) =>
	plusSeats(row) > 0 ? PLUS_ONLY_RANK : OCCUPANCY_RANK[row.occupancy];

const byName = (a: Row, b: Row) =>
	(a.server.state?.hostname ?? a.server.address).localeCompare(
		b.server.state?.hostname ?? b.server.address,
		undefined,
		{ numeric: true }
	);

/** Servers that never answered go last in every order. */
const offlineLast = (a: Row, b: Row) =>
	Number(a.occupancy === "offline") - Number(b.occupancy === "offline");

const COMPARE: Record<SortKey, (a: Row, b: Row) => number> = {
	/**
	 * Where a player most likely wants to be: a game that is on and has room,
	 * in a ping band that plays well, with the most people. Exact ping only
	 * breaks ties, so 12 ms with 18 players beats 8 ms with one.
	 */
	best: (a, b) =>
		roomRank(a) - roomRank(b) ||
		Number(Boolean(a.server.state?.locked)) -
			Number(Boolean(b.server.state?.locked)) ||
		gradeRank(a) - gradeRank(b) ||
		b.humans - a.humans ||
		msOf(a) - msOf(b) ||
		byName(a, b),
	name: (a, b) => offlineLast(a, b) || byName(a, b),
	ping: (a, b) =>
		offlineLast(a, b) ||
		msOf(a) - msOf(b) ||
		b.humans - a.humans ||
		byName(a, b),
	players: (a, b) =>
		offlineLast(a, b) ||
		b.humans + b.connecting - (a.humans + a.connecting) ||
		msOf(a) - msOf(b) ||
		byName(a, b),
};

function matchesQuery(row: Row, query: string): boolean {
	const q = query.trim().toLowerCase();
	if (!q) {
		return true;
	}
	const s = row.server;
	const hay = [
		s.state?.hostname,
		s.state?.map,
		s.state?.mapName,
		s.state?.missionName,
		s.countryId,
		s.id,
		s.address,
		s.alias,
		row.location?.label,
		row.mode.label,
	]
		.filter(Boolean)
		.join("\n")
		.toLowerCase();
	return q.split(WHITESPACE).every((word) => hay.includes(word));
}

/** Server ids (`serverId`) the signed-in player favourited. */
export type FavoriteIds = ReadonlySet<string>;

const NO_FAVORITES: FavoriteIds = new Set();

/**
 * Rows that pass every filter except `kind` (the kind tabs count these).
 * `favorites` is the player's favourite servers, for the Favourites filter.
 */
export function withoutKind(
	rows: readonly Row[],
	f: Filters,
	favorites: FavoriteIds = NO_FAVORITES
): Row[] {
	return rows.filter(
		(row) =>
			(!f.favorites || favorites.has(row.server.serverId)) &&
			(!f.region || row.server.region === f.region) &&
			(!f.place || row.server.countryId === f.place) &&
			(!f.hasPlayers || row.humans > 0) &&
			(!f.hasRoom || row.occupancy === "open" || row.occupancy === "quiet") &&
			matchesQuery(row, f.query)
	);
}

/**
 * The player's favourites first, each part in the chosen order. A server
 * that never answered still goes last, favourite or not. Only the default
 * Best order pins them (#1168): Most players, Ping and Name sort the whole
 * list.
 */
export function favoritesFirst(
	compare: (a: Row, b: Row) => number,
	favorites: FavoriteIds
): (a: Row, b: Row) => number {
	if (favorites.size === 0) {
		return compare;
	}
	const rank = (row: Row) => (favorites.has(row.server.serverId) ? 0 : 1);
	return (a, b) => offlineLast(a, b) || rank(a) - rank(b) || compare(a, b);
}

export function visibleRows(
	rows: readonly Row[],
	f: Filters,
	favorites: FavoriteIds = NO_FAVORITES
): Row[] {
	const { kind } = f;
	const kept = withoutKind(rows, f, favorites).filter(
		(row) => !kind || row.kinds.includes(kind)
	);
	const compare = COMPARE[f.sort];
	return kept.sort(
		f.sort === "best" ? favoritesFirst(compare, favorites) : compare
	);
}

/**
 * The favourites among the rows every other filter leaves (the kind
 * included): what the Favourites filter would show.
 */
export const favoriteRows = (
	rows: readonly Row[],
	f: Filters,
	favorites: FavoriteIds
): Row[] => visibleRows(rows, { ...f, favorites: true }, favorites);

/** Kinds that at least one of these rows has, in display order. */
export function kindsPresent(
	rows: readonly Row[]
): { count: number; key: Kind; label: string }[] {
	return KINDS.map((k) => ({
		...k,
		count: rows.filter((row) => row.kinds.includes(k.key)).length,
	})).filter((k) => k.count > 0);
}

/**
 * The server "Join best" opens: on, not locked, room for one more, and the
 * top of the "best for you" order. People on it count for more than an empty
 * server unless nothing has people.
 */
export function bestRow(rows: readonly Row[]): Row | null {
	const open = rows
		.filter(
			(row) =>
				(row.occupancy === "open" || row.occupancy === "quiet") &&
				!row.server.state?.locked
		)
		.sort(COMPARE.best);
	return open[0] ?? null;
}
