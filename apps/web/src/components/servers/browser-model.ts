/**
 * The server browser's list logic: which servers show, in what order, and
 * what a ping reading means for a row, a place and a region. Pure
 * (bun-tested); the components only draw what this returns.
 */
import { pingTarget } from "@hype/contracts/servers-limits";

import { gradePing, type PingGrade } from "@/lib/ping/grade";
import type { PingReading, PingReadings } from "@/lib/ping/use-pings";

import { locationOf, type ServerLocation } from "./locations";
import { type Mode, modeOf } from "./modes";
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
	| "afk";

export const KINDS: readonly { key: Kind; label: string }[] = [
	{ key: "featured", label: "Featured" },
	{ key: "new", label: "New" },
	{ key: "dailyraid", label: "Daily raid" },
	{ key: "highperformance", label: "High performance" },
	{ key: "machineattacks", label: "Machine Attacks" },
	{ key: "mvm", label: "Mann vs Machine" },
	{ key: "afk", label: "Chill zone" },
];

/** What the page knows about one server's ping right now. */
export type RowPing =
	/** The server has no ping point: nothing to time. */
	| { state: "none" }
	| { state: "measuring" }
	| { state: "failed" }
	| {
			at: number;
			grade: PingGrade;
			jitter: number;
			ms: number;
			/** A newer reading is on its way; this is the one before it. */
			refreshing: boolean;
			state: "ok";
	  };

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
	readings: PingReadings
): RowPing {
	if (!target) {
		return { state: "none" };
	}
	const r: PingReading | undefined = readings.get(target);
	if (!r) {
		return { state: "measuring" };
	}
	if (r.status === "failed") {
		return { state: "failed" };
	}
	const value = r.status === "ok" ? r : r.last;
	if (!value) {
		return { state: "measuring" };
	}
	return {
		at: value.at,
		grade: gradePing(value.ms),
		jitter: value.jitter,
		ms: value.ms,
		refreshing: r.status === "measuring",
		state: "ok",
	};
}

/** Region slug of the URL (/servers/asia) to the region id servers carry. */
export const regionIdOf = (slug: string): string =>
	REGIONS.find((r) => r.slug === slug && r.slug !== "")?.id ?? "";

export function toRows(
	servers: readonly ServerView[],
	readings: PingReadings
): Row[] {
	return servers.map((server) => {
		const target = pingTarget(server.pingUrl);
		const st = server.state;
		return {
			bots: st?.bots ?? 0,
			connecting: st?.connecting ?? 0,
			humans: st?.players ?? 0,
			kinds: kindsOf(server),
			location: locationOf(server.countryId),
			mode: modeOf(server),
			occupancy: occupancyOf(server),
			ping: readPing(target, readings),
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
		const target = pingTarget(s.pingUrl);
		if (target) {
			out.add(target);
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
		OCCUPANCY_RANK[a.occupancy] - OCCUPANCY_RANK[b.occupancy] ||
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
 * that never answered still goes last, favourite or not.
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
	return kept.sort(favoritesFirst(COMPARE[f.sort], favorites));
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

export interface Place {
	code: string;
	location: ServerLocation;
	ping: RowPing;
	players: number;
	servers: number;
	slots: number;
}

function betterPing(a: RowPing, b: RowPing): RowPing {
	if (a.state === "ok" && b.state === "ok") {
		return a.ms <= b.ms ? a : b;
	}
	if (a.state === "ok") {
		return a;
	}
	if (b.state === "ok") {
		return b;
	}
	// measuring beats failed beats none: the most hopeful state wins
	const rank = { failed: 1, measuring: 2, none: 0 } as const;
	return rank[a.state] >= rank[b.state] ? a : b;
}

/** The best reading among rows (a region, a place or the whole list). */
export const bestPing = (rows: readonly Row[]): RowPing =>
	rows.reduce<RowPing>((best, row) => betterPing(best, row.ping), {
		state: "none",
	});

/** Server places on the map, one per `countryId` the map knows. */
export function places(rows: readonly Row[]): Place[] {
	const out = new Map<string, Place>();
	for (const row of rows) {
		if (!row.location) {
			continue;
		}
		const code = row.server.countryId;
		const place = out.get(code) ?? {
			code,
			location: row.location,
			ping: { state: "none" } as RowPing,
			players: 0,
			servers: 0,
			slots: 0,
		};
		place.servers += 1;
		place.players += row.humans + row.connecting;
		place.slots += row.slots;
		place.ping = betterPing(place.ping, row.ping);
		out.set(code, place);
	}
	return [...out.values()].sort(
		(a, b) =>
			(a.ping.state === "ok" ? a.ping.ms : Number.POSITIVE_INFINITY) -
				(b.ping.state === "ok" ? b.ping.ms : Number.POSITIVE_INFINITY) ||
			b.players - a.players ||
			a.location.label.localeCompare(b.location.label)
	);
}
