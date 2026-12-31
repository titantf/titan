// The server queue's rules (#510), without a database: who goes to which
// server now, and what somebody who waits is waiting for.
//
// - A server with enough people for a game (`need`, the seeding target) takes
//   waiting players at once, while it has seats.
// - A server with fewer waits until the people on it and the ones waiting are
//   enough; then everybody who fits goes there together.
// - The longest wait goes first. A party goes to one server or waits.
// - A party with somebody on one of the servers already follows them there: its
//   leader at once, another member when that makes a game.
// - Once some of a party arrived, or have a place kept, the others go there or
//   wait for a seat there: never to another server. Unless the leader plays on
//   one of the servers and waits with them: that one is their first choice.
import type { ServerQueueState } from "@hype/contracts/server-queue";

/** Somebody whose page was not heard from this long does not start a game. */
export const QUEUE_FRESH_MS = 90_000;

export interface QueueServer {
	/** The server listed everyone on it: a player not in `playing` is not there. */
	complete: boolean;
	/** People still loading in, without names: they may hold a kept place. */
	connecting: number;
	connectUrl: string;
	/** Seats nobody holds: people, joiners and Titan+ seats taken off. */
	free: number;
	/** Kept for somebody's "Challenge now" until they are on it. */
	held: boolean;
	id: string;
	/** Seats kept for people who come by "Challenge now". */
	kept: number;
	map: string;
	name: string;
	/** People that make a game there. */
	need: number;
	/** Nobody can get a seat, whoever holds a place. */
	packed: boolean;
	people: number;
	/** SteamID64 of the people on it. */
	playing: ReadonlySet<string>;
	/** Only the seats for Titan+ and staff are left; others are sent away. */
	plusOnly: boolean;
}

export interface QueueRow {
	joinedAt: Date;
	matchId: string | null;
	partyId: string | null;
	partyLeader: string | null;
	/** SteamID64 of everybody in the party, with or without a row. */
	partyMembers?: readonly string[];
	reservedUntil: Date | null;
	seenAt: Date;
	serverId: string | null;
	serverIds: string[];
	steamId: string;
}

export interface QueueMatch {
	serverId: string;
	/** With those of a party who play there already. */
	steamIds: string[];
}

type Servers = ReadonlyMap<string, QueueServer>;

/** People that go together: a party, or one player. */
interface Unit {
	joinedAt: number;
	/** The server the party is on or going to: the first choice. */
	partyServer: string | null;
	/** One of them plays on a server they queued for, so they start no other. */
	seated: boolean;
	serverIds: string[];
	steamIds: string[];
}

interface Seats {
	free: number;
	/** People there and on the way. */
	people: number;
	server: QueueServer;
}

const isWaiting = (row: QueueRow, now: Date) =>
	row.matchId === null &&
	now.getTime() - row.seenAt.getTime() <= QUEUE_FRESH_MS;

/** A kept place of somebody who is not on the server yet. */
const holdsSeat = (row: QueueRow, servers: Servers, now: Date) =>
	row.serverId !== null &&
	row.reservedUntil !== null &&
	row.reservedUntil > now &&
	!servers.get(row.serverId)?.playing.has(row.steamId);

function seatsOf(
	servers: Servers,
	rows: readonly QueueRow[],
	now: Date
): Map<string, Seats> {
	const seats = new Map<string, Seats>();
	for (const server of servers.values()) {
		const { connecting, free, held, kept, people } = server;
		seats.set(server.id, {
			free: held ? 0 : free - Math.max(0, kept - connecting),
			people: people + kept,
			server,
		});
	}
	// `free` is without the seats of people who load in. Kept places come off
	// after those: a matched player who loads in takes one seat, not two.
	const loading = new Map(
		[...servers.values()].map((server) => [
			server.id,
			Math.max(0, server.connecting - server.kept),
		])
	);
	for (const row of rows) {
		const seat = seats.get(row.serverId ?? "");
		if (seat && holdsSeat(row, servers, now)) {
			const left = loading.get(seat.server.id) ?? 0;
			if (left > 0) {
				loading.set(seat.server.id, left - 1);
			} else {
				seat.free -= 1;
			}
			seat.people += 1;
		}
	}
	return seats;
}

/** They are on the server that was kept for them, or still on the way. */
const isGoing = (row: QueueRow, servers: Servers, now: Date) =>
	holdsSeat(row, servers, now) ||
	Boolean(servers.get(row.serverId ?? "")?.playing.has(row.steamId));

/**
 * The one server left for `row`: some of its party have a place kept there, or
 * arrived and are out of the queue. Null: the party can still pick together.
 */
function fixedServerOf(
	row: QueueRow,
	theirs: readonly QueueRow[],
	servers: Servers,
	now: Date
): string | null {
	const mine = row.serverIds.flatMap((id) => servers.get(id) ?? []);
	const goes = mine.find((server) =>
		theirs.some(
			(one) => one.serverId === server.id && isGoing(one, servers, now)
		)
	);
	if (goes) {
		return goes.id;
	}
	// A leader who waits on one of them comes first, wherever a member went.
	const leader = row.partyLeader ?? "";
	const leaderWaits = theirs.some(
		(one) => one.matchId === null && one.steamId === leader
	);
	if (leaderWaits && mine.some((server) => server.playing.has(leader))) {
		return null;
	}
	const queued = new Set(theirs.map((one) => one.steamId));
	const arrived = [leader, ...(row.partyMembers ?? [])].filter(
		(steamId) => !queued.has(steamId)
	);
	for (const steamId of arrived) {
		const there = mine.find((server) => server.playing.has(steamId));
		if (there) {
			return there.id;
		}
	}
	return null;
}

/** Where the party of `row` is: the only server for it, or its first choice. */
function partyServerOf(
	row: QueueRow,
	rows: readonly QueueRow[],
	servers: Servers,
	now: Date
): { fixed: boolean; id: string | null } {
	if (row.partyId === null) {
		return { fixed: false, id: null };
	}
	const theirs = rows.filter((one) => one.partyId === row.partyId);
	const only = fixedServerOf(row, theirs, servers, now);
	if (only) {
		return { fixed: true, id: only };
	}
	const leader = row.partyLeader;
	const there =
		leader && leader !== row.steamId
			? [...servers.values()].find((one) => one.playing.has(leader))
			: undefined;
	return { fixed: false, id: there?.id ?? null };
}

/** Party members go together while they queue for a server they share. */
function joinUnit(units: Unit[], unit: Unit): void {
	for (const other of units) {
		const shared = other.serverIds.filter((id) => unit.serverIds.includes(id));
		if (shared.length > 0) {
			other.partyServer ??= unit.partyServer;
			other.seated ||= unit.seated;
			other.serverIds = shared;
			other.steamIds.push(...unit.steamIds);
			return;
		}
	}
	units.push(unit);
}

function unitsOf(
	rows: readonly QueueRow[],
	servers: Servers,
	now: Date
): Unit[] {
	const parties = new Map<string, Unit[]>();
	const waiting = rows
		.filter((row) => isWaiting(row, now))
		.toSorted(
			(a, b) =>
				a.joinedAt.getTime() - b.joinedAt.getTime() ||
				a.steamId.localeCompare(b.steamId)
		);
	for (const row of waiting) {
		const key = row.partyId ?? `player:${row.steamId}`;
		const units = parties.get(key) ?? [];
		parties.set(key, units);
		const { fixed, id: partyServer } = partyServerOf(row, rows, servers, now);
		joinUnit(units, {
			joinedAt: row.joinedAt.getTime(),
			partyServer,
			seated: row.serverIds.some((id) =>
				servers.get(id)?.playing.has(row.steamId)
			),
			serverIds: fixed && partyServer ? [partyServer] : row.serverIds,
			steamIds: [row.steamId],
		});
	}
	return [...parties.values()].flat().sort((a, b) => a.joinedAt - b.joinedAt);
}

const fits = (unit: Unit, seat: Seats) =>
	unit.serverIds.includes(seat.server.id) &&
	seat.free >= unit.steamIds.length &&
	!unit.steamIds.some((id) => seat.server.playing.has(id));

/** `unit` first, then everybody else who can start this server with them. */
function groupFor(unit: Unit, units: readonly Unit[], seat: Seats): Unit[] {
	const group = [unit];
	let { free } = seat;
	free -= unit.steamIds.length;
	for (const other of units) {
		if (
			other !== unit &&
			!other.seated &&
			other.steamIds.length <= free &&
			fits(other, seat)
		) {
			group.push(other);
			free -= other.steamIds.length;
		}
	}
	return group;
}

const sizeOf = (units: readonly Unit[]) =>
	units.reduce((sum, unit) => sum + unit.steamIds.length, 0);

/** The party's server first, then the one with the most people. */
const bestFirst = (unit: Unit, seats: Iterable<Seats>): Seats[] =>
	[...seats].sort(
		(a, b) =>
			Number(b.server.id === unit.partyServer) -
				Number(a.server.id === unit.partyServer) ||
			b.people - a.people ||
			a.server.id.localeCompare(b.server.id)
	);

/** How many of `units` still have to get to `server`. */
const awayFrom = (server: QueueServer, units: readonly Unit[]) =>
	units.flatMap((unit) => unit.steamIds).filter((id) => !server.playing.has(id))
		.length;

/** Where one of the party plays already and the others can join them now. */
function seatWithParty(
	unit: Unit,
	seats: ReadonlyMap<string, Seats>
): Seats | undefined {
	return bestFirst(unit, seats.values()).find(({ free, people, server }) => {
		const away = awayFrom(server, [unit]);
		return (
			unit.serverIds.includes(server.id) &&
			away > 0 &&
			away < unit.steamIds.length &&
			free >= away &&
			(server.id === unit.partyServer || people + away >= server.need)
		);
	});
}

/** The server `unit` goes to now and who goes along; null: keep waiting. */
function pick(
	unit: Unit,
	units: readonly Unit[],
	seats: ReadonlyMap<string, Seats>
): { group: Unit[]; seat: Seats } | null {
	const theirs = unit.seated ? seatWithParty(unit, seats) : undefined;
	if (theirs) {
		return { group: [unit], seat: theirs };
	}
	const open = bestFirst(unit, seats.values()).filter((s) => fits(unit, s));
	const running = open.find(
		(s) => s.people >= s.server.need || s.server.id === unit.partyServer
	);
	if (running) {
		return { group: [unit], seat: running };
	}
	if (unit.seated) {
		return null;
	}
	for (const seat of open) {
		const group = groupFor(unit, units, seat);
		if (seat.people + sizeOf(group) >= seat.server.need) {
			return { group, seat };
		}
	}
	return null;
}

/** Everybody who can go now. Pure: the same rows give the same matches. */
export function planMatches(
	servers: Servers,
	rows: readonly QueueRow[],
	now: Date
): QueueMatch[] {
	const seats = seatsOf(servers, rows, now);
	let units = unitsOf(rows, servers, now);
	const matches: QueueMatch[] = [];
	for (const unit of [...units]) {
		const found = units.includes(unit) ? pick(unit, units, seats) : null;
		if (found) {
			const { group, seat } = found;
			const coming = awayFrom(seat.server, group);
			seat.free -= coming;
			seat.people += coming;
			units = units.filter((other) => !group.includes(other));
			matches.push({
				serverId: seat.server.id,
				steamIds: group.flatMap((one) => one.steamIds),
			});
		}
	}
	return matches;
}

/**
 * Whether a player who waits may leave on their own. A party waits together
 * while its leader does: they take everybody out. A leader who plays on one of
 * the servers already is in a game, so they hold nobody.
 */
export const mayLeave = (
	row: QueueRow,
	rows: readonly QueueRow[],
	servers: Servers = new Map()
): boolean =>
	row.partyId === null ||
	row.partyLeader === row.steamId ||
	!rows.some(
		(one) =>
			one.matchId === null &&
			one.partyId === row.partyId &&
			one.steamId === row.partyLeader &&
			!one.serverIds.some((id) => servers.get(id)?.playing.has(one.steamId))
	);

/** What somebody who waits is told. */
export function waitingInfo(
	servers: Servers,
	rows: readonly QueueRow[],
	steamId: string,
	now: Date
): Pick<ServerQueueState, "needed" | "party" | "waitingFor"> {
	const units = unitsOf(rows, servers, now);
	const unit = units.find((one) => one.steamIds.includes(steamId));
	const mine = [...seatsOf(servers, rows, now).values()].filter((seat) =>
		unit?.serverIds.includes(seat.server.id)
	);
	if (!unit || mine.length === 0) {
		return { needed: 0, party: 1, waitingFor: "server" };
	}
	const party = unit.steamIds.length;
	const missing = mine
		.filter((seat) => seat.free >= party && seat.people < seat.server.need)
		.map((seat) => {
			const here = unit.steamIds.some((id) => seat.server.playing.has(id));
			const coming = here
				? units.filter((one) => one !== unit && !one.seated && fits(one, seat))
				: groupFor(unit, units, seat);
			return seat.server.need - seat.people - sizeOf(coming);
		});
	if (missing.length === 0) {
		return { needed: 0, party, waitingFor: "seat" };
	}
	return {
		needed: Math.max(1, Math.min(...missing)),
		party,
		waitingFor: "players",
	};
}

/**
 * What became of a kept place; null: still on the way. `plus`: the player may
 * take the seats kept for Titan+ and staff.
 */
export function matchEnd(
	row: QueueRow,
	servers: Servers,
	now: Date,
	plus: boolean
): "arrived" | "expired" | "lost" | null {
	const server = servers.get(row.serverId ?? "");
	if (server?.playing.has(row.steamId)) {
		return "arrived";
	}
	if (!row.reservedUntil || row.reservedUntil <= now) {
		return "expired";
	}
	// Full only counts when the server named everyone on it: a list that runs
	// behind may miss the player who took the last seat.
	// Somebody who is loading in may be this player, who then has a seat.
	const full =
		server?.packed || (server?.plusOnly && server.connecting === 0 && !plus);
	return !server || (full && server.complete) ? "lost" : null;
}

/** The server they queued for with a game on where the player is already. */
export const alreadyPlaying = (row: QueueRow, servers: Servers) =>
	row.serverIds
		.map((id) => servers.get(id))
		.find((s) => s?.playing.has(row.steamId) && s.people >= s.need) ?? null;

/**
 * They play on `joined`, but their party still waits for places or goes
 * somewhere else: they stay in the queue with it.
 */
export const partyStillWaits = (
	row: QueueRow,
	rows: readonly QueueRow[],
	joined: QueueServer
): boolean =>
	row.partyId !== null &&
	(row.matchId === null
		? rows.some(
				(one) =>
					one.partyId === row.partyId &&
					one.matchId === null &&
					!joined.playing.has(one.steamId)
			)
		: row.serverId !== joined.id);
