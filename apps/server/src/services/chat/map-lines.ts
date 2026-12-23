// Map changes in the chat of the other game servers (titantf/titan#1513):
// "(EU - MvM x1000) is changing to Upward" when a server leaves its map
// (`server.changing`), "is now on Upward" once the new map runs
// (`server.map`). Stored in `chat_map_lines`, which the live feed passes to
// the game servers' listen call (game/players-chat/chat.ts). They are not chat
// messages, so chat stats, contracts and moderation never see them.
//
// What keeps chat quiet:
// - a change with nobody on the server says nothing;
// - a reload of the running map says nothing;
// - a start without a shown "is changing to" (a crash, a restart) is told only
//   when the map is another one or the server was away for AWAY_MS;
// - a server has one change per SERVER_GAP_MS, all servers together
//   LINES_PER_MINUTE. The second line of a shown change always comes.
import { ChatMapChangeModel, ChatMapLineModel } from "@hype/db";

import { isFlagEnabled } from "../core/flags";
import { mapKey } from "../maps/keys";
import { prettyMapName } from "../servers/format";

/** "is changing to" that arrives later than this is not news any more. */
export const CHANGING_FRESH_MS = 15_000;
/** A map start belongs to the change that began at most this long ago. */
export const PAIR_MS = 5 * 60_000;
/** A server that was gone this long is announced again on the same map. */
export const AWAY_MS = 5 * 60_000;
/** At most one change of a server in this time. */
export const SERVER_GAP_MS = 2 * 60_000;
/** And at most this many from all servers in a minute (a network restart). */
export const LINES_PER_MINUTE = 3;

const MINUTE_MS = 60_000;

/** A stored map line (lean `ChatMapLine`). */
export interface MapLineRow {
	_id: { toString: () => string };
	at: Date;
	channel: string;
	empty?: boolean;
	map: string;
	phase: "changing" | "started";
	serverName?: string;
	shown?: boolean;
}

const WORKSHOP_DIR_RE = /^workshop\//i;
const WORKSHOP_ID_RE = /\.ugc\d+$/i;
const NUMBER_RE = /^\d+$/;

/**
 * "pl_upward" → "Upward", "workshop/cp_snow_day.ugc123" → "Snow Day". Empty
 * for a workshop map that is only known by its number.
 */
export function readableMap(map: string): string {
	const file = map
		.trim()
		.replace(WORKSHOP_DIR_RE, "")
		.replace(WORKSHOP_ID_RE, "");
	return NUMBER_RE.test(file) ? "" : prettyMapName(file).trim();
}

/** The words after the server's tag. */
export const mapLineText = (row: Pick<MapLineRow, "map" | "phase">): string =>
	`${row.phase === "changing" ? "is changing to" : "is now on"} ${readableMap(row.map)}`;

/** Whether a new change of this server fits the limits. */
async function withinLimits(channel: string, at: Date): Promise<boolean> {
	const time = at.getTime();
	const [recentHere, recentAll] = await Promise.all([
		ChatMapLineModel.exists({
			at: { $gt: new Date(time - SERVER_GAP_MS) },
			channel,
			shown: true,
		}),
		ChatMapLineModel.countDocuments({
			at: { $gt: new Date(time - MINUTE_MS) },
			paired: false,
			shown: true,
		}),
	]);
	return !recentHere && recentAll < LINES_PER_MINUTE;
}

/** Whether map lines of this server and map can be shown at all. */
const showable = async (
	serverName: string | null,
	map: string
): Promise<boolean> =>
	serverName !== null &&
	readableMap(map) !== "" &&
	(await isFlagEnabled("crossServerChat"));

/**
 * A server leaves its map. The row is stored even when it is not shown: the
 * start of the next map then knows about it.
 */
export async function announceMapChanging(input: {
	at: Date;
	channel: string;
	/** Humans in game when the change was asked for. */
	humans: number;
	/** How long the event took to arrive. */
	lateMs: number;
	map: string;
	/** Display name, or null for a server that is not public. */
	serverName: string | null;
}): Promise<void> {
	const { at, channel, serverName } = input;
	const map = input.map.trim();
	if (!(map && channel)) {
		return;
	}
	const running = await ChatMapChangeModel.findOne({ channel })
		.sort({ at: -1 })
		.select({ map: 1 })
		.lean<{ map: string } | null>();
	const empty = input.humans <= 0;
	const shown =
		!empty &&
		input.lateMs <= CHANGING_FRESH_MS &&
		mapKey(running?.map ?? "") !== mapKey(map) &&
		(await showable(serverName, map)) &&
		(await withinLimits(channel, at));
	await ChatMapLineModel.create({
		at,
		channel,
		empty,
		map,
		phase: "changing",
		serverName: serverName ?? "",
		shown,
	});
}

/** The change a map start belongs to: the server's newest row, if it is one. */
async function changeBefore(
	channel: string,
	at: Date
): Promise<MapLineRow | null> {
	const row = await ChatMapLineModel.findOne({
		at: { $gt: new Date(at.getTime() - PAIR_MS), $lte: at },
		channel,
	})
		.sort({ at: -1, _id: -1 })
		.lean<MapLineRow | null>();
	return row?.phase === "changing" ? row : null;
}

/** A map started on a server. */
export async function announceMapStarted(input: {
	at: Date;
	/** How long the server was away before this start. */
	awayMs: number;
	channel: string;
	map: string;
	/** The map it started before this one; null when none is known. */
	previousMap: string | null;
	/** Display name, or null for a server that is not public. */
	serverName: string | null;
}): Promise<void> {
	const { at, channel, previousMap, serverName } = input;
	const map = input.map.trim();
	if (!(map && channel)) {
		return;
	}
	const change = await changeBefore(channel, at);
	const paired = change?.shown === true;
	const news =
		!change?.empty &&
		previousMap !== null &&
		(mapKey(previousMap) !== mapKey(map) || input.awayMs >= AWAY_MS);
	const shown =
		(paired || news) &&
		(await showable(serverName, map)) &&
		(paired || (await withinLimits(channel, at)));
	await ChatMapLineModel.create({
		at,
		channel,
		map,
		paired,
		phase: "started",
		serverName: serverName ?? "",
		shown,
	});
}
