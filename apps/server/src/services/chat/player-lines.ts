// Joins, leaves and hops of the public servers as system lines
// (titantf/titan#1569): "Kiwi moved from [SG] x10 to [HK] x1000" in the chat
// of the other game servers, in Global and in the servers' own channels.
//
// A game server only reports that a session began or ended. What that means is
// known a moment later, so a line waits before it is written:
// - a leave waits LEAVE_WAIT_MS. When the player shows up again in that time it
//   was a reconnect, a restart (no line) or a hop (one line, never two);
// - a server that went down or restarted meanwhile says nothing, nor does a
//   plugin reload;
// - a map change keeps the session open and never gets here.
// What keeps chat quiet: a few lines per player (PLAYER_LINES), several players
// of one server share a line, and the game servers print at most
// RELAYED_PER_MINUTE lines from the whole network (the website keeps them all).
//
// Rows go to `chat_player_lines`, never to `chat_messages`: chat stats,
// contracts, unread counts, notifications and moderation do not see them.
// Lines still waiting when the API restarts are lost.
import {
	ChatPlayerLineModel,
	GamePresenceModel,
	GameServerModel,
	type mongoose,
	ProfileModel,
	ServerLiveModel,
} from "@hype/db";

import { ENV } from "../../env.server";
import { hitMongo } from "../../lib/rate-limit";
import { logEvent } from "../../lib/request-log";
import { isFlagEnabled } from "../core/flags";
import { CONNECT_TARGET_RE } from "../servers/format";
import { liveRowOf } from "../servers/live-state/read";
import { LISTED_SERVERS } from "../servers/servers-live";
import { cleanServerName } from "./format";

/** A leave is told when the player did not show up again in this time. */
export const LEAVE_WAIT_MS = 45_000;
/** A join waits this long, for the end of the session before it to arrive. */
export const JOIN_WAIT_MS = 4000;
/** Joining another server this soon after the last one is a hop. */
export const HOP_MS = 60_000;
/** Coming back to the same server this soon is a reconnect. */
export const RECONNECT_MS = 5 * 60_000;
/** A start or end that arrives later than this is not news any more. */
export const FRESH_MS = 30_000;
/** Lines of one kind and server that come in this time are looked at together. */
export const COMBINE_MS = 2000;
/** More players than this share one line. */
export const COMBINE_OVER = 3;
/** Lines one player causes per PLAYER_WINDOW_MS. */
export const PLAYER_LINES = 4;
const PLAYER_WINDOW_MS = 5 * 60_000;
/** Lines the game servers print per minute, the whole network together. */
export const RELAYED_PER_MINUTE = 10;
const MINUTE_MS = 60_000;

/** Ends that are the server's doing, not the player's. */
const SERVER_REASON_RE = /reload|restart|shut(?:ting)?\s*down/i;

type ObjectId = mongoose.Types.ObjectId;

/** A session that began or ended on a game server. */
export interface SessionMove {
	at: Date;
	/** How long the event took to arrive. */
	lateMs: number;
	server: {
		_id: ObjectId;
		address: string;
		name: string;
		suspended: boolean;
		trust: string;
	};
	sessionId: string;
	steamId: string;
}

/** What a move turned out to be. */
export interface PlayerMove {
	channel: string;
	fromChannel?: string;
	fromServerName?: string;
	kind: "hop" | "join" | "leave";
	serverName: string;
	steamId: string;
}

/** Whether a move can become a line at all. */
export const isNews = ({ lateMs, server, steamId }: SessionMove): boolean =>
	Boolean(steamId) &&
	lateMs <= FRESH_MS &&
	server.trust !== "dev" &&
	!server.suspended;

/**
 * The name of a server on the public list, else null. A registry row that is
 * only named by its address goes by its hostname.
 */
async function publicServer(
	serverId: ObjectId
): Promise<{ address: string; name: string } | null> {
	const server = await GameServerModel.findOne(
		{ _id: serverId, ...LISTED_SERVERS },
		{ address: 1, alias: 1 }
	).lean<{ address: string; alias?: string | null } | null>();
	if (!server) {
		return null;
	}
	const alias = server.alias?.trim() ?? "";
	if (alias && !CONNECT_TARGET_RE.test(alias)) {
		return { address: server.address, name: alias };
	}
	const live = await ServerLiveModel.findOne(
		{ serverId },
		{ hostname: 1 }
	).lean<{ hostname?: string } | null>();
	return {
		address: server.address,
		name: cleanServerName(live?.hostname ?? ""),
	};
}

/** Whether the player hides that they are online. */
const isPrivate = async (steamId: string): Promise<boolean> =>
	(await ProfileModel.exists({
		"settings.privateProfile": true,
		steamId,
	})) !== null;

/** Whether chat said that the player left after `at`. */
const toldLeft = async (steamId: string, at: Date): Promise<boolean> =>
	(await ChatPlayerLineModel.exists({
		at: { $gte: at },
		kind: "leave",
		"players.steamId": steamId,
	})) !== null;

interface PresenceRow {
	endedAt: Date | null;
	endedBy: string | null;
	serverId: ObjectId;
	sessionId: string;
	startedAt: Date;
}

const PRESENCE_FIELDS = {
	endedAt: 1,
	endedBy: 1,
	serverId: 1,
	sessionId: 1,
	startedAt: 1,
} as const;

/**
 * When the player was last on the server of an older session, as seen from a
 * join at `at`. A session closed by that join never reported its end (the
 * server crashed or restarted): they came straight from there.
 */
function lastThere(row: PresenceRow, at: Date): Date | null {
	if (row.endedBy === "superseded" || row.endedAt === null) {
		return at;
	}
	return row.endedBy === "event" ? row.endedAt : null;
}

/** What a session start was: a join, a hop, or nothing new (a reconnect). */
export async function settleJoin(
	move: SessionMove
): Promise<PlayerMove | null> {
	const { at, sessionId, steamId } = move;
	const server = await publicServer(move.server._id);
	if (!server || (await isPrivate(steamId))) {
		return null;
	}
	const [current, before] = await Promise.all([
		GamePresenceModel.findOne(
			{ sessionId, steamId },
			PRESENCE_FIELDS
		).lean<PresenceRow | null>(),
		GamePresenceModel.findOne(
			{ sessionId: { $ne: sessionId }, startedAt: { $lte: at }, steamId },
			PRESENCE_FIELDS
		)
			.sort({ startedAt: -1 })
			.lean<PresenceRow | null>(),
	]);
	if (!current || current.endedAt) {
		return null; // gone again already
	}
	const line: PlayerMove = {
		channel: server.address,
		kind: "join",
		serverName: server.name,
		steamId,
	};
	const left = before ? lastThere(before, at) : null;
	const gap = left ? at.getTime() - left.getTime() : Number.POSITIVE_INFINITY;
	if (!(before && left) || gap > RECONNECT_MS) {
		return line;
	}
	if (await toldLeft(steamId, left)) {
		return line;
	}
	if (before.serverId.equals(move.server._id)) {
		return null; // a reconnect or a restart of the server
	}
	const from = gap <= HOP_MS ? await publicServer(before.serverId) : null;
	return from
		? {
				...line,
				fromChannel: from.address,
				fromServerName: from.name,
				kind: "hop",
			}
		: line;
}

/** Whether the server went down, or came back up after `at`. */
async function serverRestarted(serverId: ObjectId, at: Date): Promise<boolean> {
	if (!(await liveRowOf(serverId))) {
		return true;
	}
	const live = await ServerLiveModel.findOne({ serverId }, { since: 1 }).lean<{
		since?: Date | null;
	} | null>();
	return Boolean(live?.since && live.since.getTime() > at.getTime());
}

/** What a session end was, once the wait is over: a leave, or nothing. */
export async function settleLeave(
	move: SessionMove,
	reason: string
): Promise<PlayerMove | null> {
	const { at, sessionId, steamId } = move;
	if (SERVER_REASON_RE.test(reason)) {
		return null;
	}
	const server = await publicServer(move.server._id);
	if (!server || (await isPrivate(steamId))) {
		return null;
	}
	const [ended, next] = await Promise.all([
		GamePresenceModel.findOne(
			{ sessionId, steamId },
			PRESENCE_FIELDS
		).lean<PresenceRow | null>(),
		GamePresenceModel.findOne(
			{
				$or: [{ endedAt: null }, { startedAt: { $gte: at } }],
				sessionId: { $ne: sessionId },
				steamId,
			},
			PRESENCE_FIELDS
		)
			.sort({ startedAt: -1 })
			.lean<PresenceRow | null>(),
	]);
	// Back on this server, or on another public one: the join tells it.
	if (
		next &&
		(next.serverId.equals(move.server._id) ||
			(await publicServer(next.serverId)))
	) {
		return null;
	}
	// Gone before their join was told.
	if (ended && at.getTime() - ended.startedAt.getTime() < JOIN_WAIT_MS) {
		return null;
	}
	if (await serverRestarted(move.server._id, at)) {
		return null;
	}
	return {
		channel: server.address,
		kind: "leave",
		serverName: server.name,
		steamId,
	};
}

/** Whether the game servers print this line too. */
async function isRelayed(): Promise<boolean> {
	if (!(await isFlagEnabled("crossServerChat"))) {
		return false;
	}
	const { count } = await hitMongo("chat.player-lines", MINUTE_MS);
	return count <= RELAYED_PER_MINUTE;
}

/**
 * Write what several players did on one server (the same kind and servers): a
 * line each for a few, one line together for more.
 */
export async function writePlayerLines(moves: PlayerMove[]): Promise<void> {
	const steamIds: string[] = [];
	for (const steamId of new Set(moves.map((m) => m.steamId))) {
		// biome-ignore lint/performance/noAwaitInLoops: at most a server full of players
		const { count } = await hitMongo(
			`chat.player-line.${steamId}`,
			PLAYER_WINDOW_MS
		);
		if (count <= PLAYER_LINES) {
			steamIds.push(steamId);
		}
	}
	const [first] = moves;
	if (!first || steamIds.length === 0) {
		return;
	}
	const { steamId: _steamId, ...line } = first;
	const groups =
		steamIds.length > COMBINE_OVER ? [steamIds] : steamIds.map((id) => [id]);
	for (const group of groups) {
		// biome-ignore lint/performance/noAwaitInLoops: at most COMBINE_OVER lines, in order
		await ChatPlayerLineModel.create({
			...line,
			at: new Date(),
			players: group.map((steamId) => ({ steamId })),
			relayed: await isRelayed(),
		});
	}
}

/* ----------------------------- the short waits ---------------------------- */

const failed = (error: unknown) =>
	logEvent("warn", { action: "chat.player_line_failed" }, error);

/** Run `work` after `ms`; never keeps the process alive. */
function later(ms: number, work: () => Promise<void>): void {
	// Tests settle and write lines themselves.
	if (ENV.NODE_ENV === "test") {
		return;
	}
	setTimeout(() => {
		work().catch(failed);
	}, ms).unref?.();
}

/** Moves waiting for others of the same kind and servers. */
const waiting = new Map<string, PlayerMove[]>();

function collect(move: PlayerMove | null): void {
	if (!move) {
		return;
	}
	const key = [move.kind, move.channel, move.fromChannel ?? ""].join("|");
	const group = waiting.get(key);
	if (group) {
		group.push(move);
		return;
	}
	const moves = [move];
	waiting.set(key, moves);
	later(COMBINE_MS, async () => {
		waiting.delete(key);
		await writePlayerLines(moves);
	});
}

/** A player's session began (call it once the event is committed). */
export function playerJoined(move: SessionMove): void {
	if (isNews(move)) {
		later(JOIN_WAIT_MS, async () => collect(await settleJoin(move)));
	}
}

/** A player's session ended (call it once the event is committed). */
export function playerLeft(move: SessionMove, reason: string): void {
	if (isNews(move)) {
		later(LEAVE_WAIT_MS, async () => collect(await settleLeave(move, reason)));
	}
}
