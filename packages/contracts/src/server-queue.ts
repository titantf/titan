// The server queue (titantf/titan#510): a player waits for a playlist, and
// once enough players wait together the site connects them all to one server.
//
// GET  /api/servers/queue        -> ServerQueueState (read only)
// POST /api/servers/queue        { serverIds, title, target } -> ServerQueueState
// POST /api/servers/queue/check  -> ServerQueueState (keeps the place, matches)
// POST /api/servers/queue/leave  -> { ok: true } (also "Not now" on a match)
import { z } from "zod";

import { INTERESTED_TARGET_MAX, parseInterested } from "./interested-limits";
import { SERVER_QUEUE_TITLE_MAX } from "./server-queue-limits";

/** Most servers one place in the queue covers. */
export const SERVER_QUEUE_MAX_SERVERS = 60;

const serverId = z.string().regex(/^[0-9a-f]{24}$/);

export const serverQueueJoinInputSchema = z
	.object({
		/**
		 * The servers the player would play on: those of the picked playlist.
		 * Without any the site takes those of `target`.
		 */
		serverIds: z.array(serverId).max(SERVER_QUEUE_MAX_SERVERS).default([]),
		/** What they queue for, an `interestedKey`: the party plays it too (#2202). */
		target: z
			.string()
			.max(INTERESTED_TARGET_MAX)
			.refine((key) => parseInterested(key) !== null, "Unknown target")
			.optional(),
		/**
		 * What the player queues for (the playlist's name). Only they see it.
		 * Without one it is the name of `target`.
		 */
		title: z.string().trim().max(SERVER_QUEUE_TITLE_MAX).default(""),
	})
	.refine(
		({ serverIds, target, title }) =>
			Boolean(target) || (serverIds.length > 0 && title.length > 0),
		"Send serverIds and a title, or a target"
	);
export type ServerQueueJoinInput = z.infer<typeof serverQueueJoinInputSchema>;

/** A place kept on a server. */
export const serverQueueMatchSchema = z.object({
	/** steam://connect link. */
	connectUrl: z.string(),
	/** One id per match: a client connects once for each. */
	id: z.string(),
	map: z.string(),
	/** ISO time until which the place is kept. */
	reservedUntil: z.string(),
	server: z.string(),
});
export type ServerQueueMatch = z.infer<typeof serverQueueMatchSchema>;

export const serverQueueStateSchema = z.object({
	/** ISO time the player joined the queue; null when not in it. */
	joinedAt: z.string().nullable(),
	/** Set for `matched`, `arrived` and `expired`. */
	match: serverQueueMatchSchema.nullable(),
	/**
	 * Set while waiting. False: the leader of the player's party waits too, and
	 * only they take everybody out.
	 */
	mayLeave: z.boolean().optional(),
	/** Players still missing before the nearest server starts (`waitingFor` "players"). */
	needed: z.number().int().nonnegative(),
	/** People of the player's party in the queue for the same servers, the player included. */
	party: z.number().int().nonnegative(),
	/**
	 * idle: not in the queue. waiting. matched: go to `match`. arrived: the
	 * player is on the server. expired: they did not come in time. The last two
	 * are said once; the player is out of the queue.
	 */
	state: z.enum(["idle", "waiting", "matched", "arrived", "expired"]),
	title: z.string(),
	/** players: too few wait. seat: every server is full. server: none is up. */
	waitingFor: z.enum(["players", "seat", "server"]),
});
export type ServerQueueState = z.infer<typeof serverQueueStateSchema>;
