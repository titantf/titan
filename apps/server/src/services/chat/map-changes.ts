// Map starts in chat. The game event `server.map` stores one row per map
// start (`recordMapChange`); the chat returns them with its history
// (messages.ts) and the live feed pushes new ones (live/feed.ts, hub kind
// "map"). A server channel shows every start of its server as a marker
// between the lines. The global channel shows only the rows marked `global`:
// a public server moved to a different map, at most one line per server in
// GLOBAL_LINE_GAP_MS and GLOBAL_LINES_PER_MINUTE from all servers, drawn as a
// system line "<server> changed map to <map>" with a Connect link.
import type { ChatMapChange } from "@hype/contracts/chat";
import { ChatMapChangeModel, GLOBAL_CHAT_CHANNEL } from "@hype/db";

import { mapMode } from "../game/server-admin/hop-modes";
import { mapKey } from "../maps/keys";
import { loadEntryFacts, type MapEntryFacts } from "../maps/list-sources";
import { steamLinks } from "../servers/steam-link";
import { CHANNEL_PAGE_LIMIT } from "./format";
import {
	type ChatServerNames,
	chatServerNames,
	serverLabel,
} from "./server-names";

export type ChatMapChangeDto = ChatMapChange<Date>;

/** A stored map start (lean `ChatMapChange`). */
export interface MapChangeRow {
	_id: { toString: () => string };
	at: Date;
	channel: string;
	/** steam://connect target, set on global rows. */
	connect?: string;
	/** Also a line in the global channel. */
	global?: boolean;
	map: string;
	/** Server display name at the time, set on global rows. */
	serverName?: string;
}

/** The server of a map start that may be announced in Global. */
export interface MapChangeServer {
	/** steam://connect target (`host[:port]`). */
	connect: string;
	/** Display name (GameServer alias, else address, as in-game lines store it). */
	name: string;
}

/**
 * A reload of the same map within this time is not a new marker (a server
 * restart loop or `changelevel` to the map that is already running).
 */
export const SAME_MAP_QUIET_MS = 5 * 60_000;

/** Global shows at most one map change of a server in this time (a vote chain). */
export const GLOBAL_LINE_GAP_MS = 5 * 60_000;

/** And at most this many from all servers in a minute (servers restarting together). */
export const GLOBAL_LINES_PER_MINUTE = 3;

const MINUTE_MS = 60_000;

const DUPLICATE_KEY = 11_000;

/**
 * Whether a map start is a line in Global: a different map from the one the
 * server ran before (a restart on the same map is not a change), and within
 * the per-server and network-wide limits.
 */
async function announces(
	channel: string,
	at: Date,
	map: string,
	previous: { map: string } | null
): Promise<boolean> {
	if (!previous || mapKey(previous.map) === mapKey(map)) {
		return false;
	}
	const time = at.getTime();
	const [recentHere, recentAll] = await Promise.all([
		ChatMapChangeModel.exists({
			at: {
				$gt: new Date(time - GLOBAL_LINE_GAP_MS),
				$lt: new Date(time + GLOBAL_LINE_GAP_MS),
			},
			channel,
			global: true,
		}),
		ChatMapChangeModel.countDocuments({
			at: { $gt: new Date(time - MINUTE_MS), $lte: at },
			global: true,
		}),
	]);
	return !recentHere && recentAll < GLOBAL_LINES_PER_MINUTE;
}

/**
 * Store a map start once per game event. With `server` (a fresh event of a
 * public server) a real change is also marked for the global channel.
 * Returns the map the server started before this one (null: none known).
 */
export async function recordMapChange(input: {
	at: Date;
	channel: string;
	eventId: string;
	map: string;
	server?: MapChangeServer | null;
}): Promise<string | null> {
	const map = input.map.trim();
	if (!(map && input.channel)) {
		return null;
	}
	const last = await ChatMapChangeModel.findOne({ channel: input.channel })
		.sort({ at: -1 })
		.select({ at: 1, map: 1 })
		.lean<{ at: Date; map: string } | null>();
	if (
		last &&
		mapKey(last.map) === mapKey(map) &&
		Math.abs(input.at.getTime() - last.at.getTime()) < SAME_MAP_QUIET_MS
	) {
		return last.map;
	}
	const { server } = input;
	const global =
		server?.name && server.connect
			? await announces(input.channel, input.at, map, last)
			: false;
	try {
		await ChatMapChangeModel.create({
			at: input.at,
			channel: input.channel,
			eventId: input.eventId,
			map,
			...(global && server
				? { connect: server.connect, global: true, serverName: server.name }
				: {}),
		});
	} catch (err) {
		// The same event delivered twice: stored already.
		if ((err as { code?: number }).code !== DUPLICATE_KEY) {
			throw err;
		}
	}
	return last?.map ?? null;
}

/** The time span of a read: `since` includes, `after` and `before` exclude. */
export interface MapChangeSpan {
	after?: Date;
	before?: Date;
	since?: Date;
}

/**
 * Map starts of a channel in a span, oldest first (newest `limit`): a server
 * channel's own, or the global channel's lines of every server.
 */
export async function mapChangesIn(
	channel: string,
	span: MapChangeSpan,
	limit = CHANNEL_PAGE_LIMIT
): Promise<ChatMapChangeDto[]> {
	const global = channel === GLOBAL_CHAT_CHANNEL;
	const at: Record<string, Date> = {};
	if (span.after) {
		at.$gt = span.after;
	}
	if (span.since) {
		at.$gte = span.since;
	}
	if (span.before) {
		at.$lt = span.before;
	}
	const where = global ? { global: true } : { channel };
	const rows = await ChatMapChangeModel.find(
		Object.keys(at).length > 0 ? { ...where, at } : where
	)
		.sort({ at: -1 })
		.limit(limit)
		.lean<MapChangeRow[]>();
	rows.reverse();
	return mapChangeDtos(rows, global);
}

const targetOf = (row: MapChangeRow) => row.connect || row.channel;

/** The server part of a global line: its name as Global shows it and its link. */
const lineServer = (
	row: MapChangeRow,
	names: ChatServerNames,
	links: ReadonlyMap<string, string>
) => ({
	connectUrl: links.get(targetOf(row)) ?? "",
	name: serverLabel(names.get(row.channel), row.serverName),
});

/**
 * Rows as the clients show them: mode from the prefix, picture if any, and
 * in the global channel (`global`) the server of the line.
 */
export async function mapChangeDtos(
	rows: readonly MapChangeRow[],
	global = false
): Promise<ChatMapChangeDto[]> {
	if (rows.length === 0) {
		return [];
	}
	const keys = [...new Set(rows.map((r) => mapKey(r.map)))];
	const [facts, names, links] = await Promise.all([
		loadEntryFacts(keys).catch(() => new Map<string, MapEntryFacts>()),
		global ? chatServerNames() : new Map<string, never>(),
		steamLinks(global ? rows.map(targetOf) : []),
	]);
	return rows.map((r) => {
		const cover = facts.get(mapKey(r.map))?.cover ?? null;
		return {
			at: r.at,
			id: String(r._id),
			map: r.map,
			mode: mapMode(r.map),
			...(global ? { server: lineServer(r, names, links) } : {}),
			thumbnail: cover ? { tint: cover.tint, url: cover.url } : null,
		};
	});
}
