// Long-poll reads of /api/game/v1 (ARCHITECTURE.md §7.2, §8): `POST
// /players:revs` and `GET /rcon` (`GET /chat/messages` has its own cursor, see
// domains/players-chat.ts). The plugin keeps ONE call of each open; the API
// holds it until something for the calling server commits, or for `wait`
// seconds, and then answers. Every answer of an API with long-poll support
// carries `wait` (the seconds it was allowed to hold the call). An API
// without it ignores the query and answers at once without `wait`; the
// plugin then repeats the call at its old interval. Fields added here are
// optional, so the answers of an older API still parse.
import { z } from "zod";

import { ObjectIdString, SteamId64, UnixSeconds } from "./common";
import { VersionSection } from "./domains/server-admin";
import { NoticeSchema } from "./envelope/batch-response";
import { LIMITS } from "./envelope/limits";
import { FlatValues, PlayerSectionRevs } from "./envelope/plugin-sync";

export const LONG_POLL = {
	/** Longest cursor (`cursor` / `since`); the plugin's buffer holds it. */
	maxCursorLength: 64,
	/** Most RCON commands one claim answer carries. */
	maxRconCommands: 10,
	/** Most seconds an API holds a call; the plugins ask for exactly this. */
	maxWaitSeconds: 20,
	/**
	 * An answer faster than this (seconds) with nothing new did not wait: the
	 * plugin waits its old interval before the next call, so an API that
	 * claims `wait` but answers at once can never make it spin.
	 */
	minHeldSeconds: 1,
} as const;

/** `?wait=` of a long-poll read: 0 (default) answers at once. */
export const LongPollWait = z.coerce
	.number()
	.int()
	.min(0)
	.max(LONG_POLL.maxWaitSeconds)
	.default(0);

/** `wait` of an answer: the accepted `?wait=` (0 when the call had none). */
export const LongPollHeld = z
	.number()
	.int()
	.min(0)
	.max(LONG_POLL.maxWaitSeconds);

/** Opaque position of a long-poll read; the plugin returns it as it is. */
export const LongPollCursor = z
	.string()
	.regex(
		new RegExp(`^[A-Za-z0-9._-]{1,${LONG_POLL.maxCursorLength}}$`),
		"Invalid cursor"
	);

/* --------------------------------- revs ----------------------------------- */

/** Query of `POST /players:revs`. */
export const RevsQuerySchema = z.object({
	/** `cursor` of the previous answer: the API answers at once when anything changed since. */
	since: LongPollCursor.optional(),
	wait: LongPollWait,
});
export type RevsQuery = z.infer<typeof RevsQuerySchema>;

/** Body of `POST /players:revs`, the SteamIDs with a session (may be empty). */
export const RevsRequestSchema = z.object({
	steamIds: z.array(SteamId64).max(LIMITS.maxRevsSteamIds),
});
export type RevsRequest = z.infer<typeof RevsRequestSchema>;

export const RevsResponseSchema = z.object({
	/**
	 * State of the calling server's boosts (#6311), `boosts.server.rev` of the
	 * bootstrap. A change wakes held calls; the plugin refetches the bootstrap
	 * when it differs.
	 */
	boostRev: z.string().max(32).optional(),
	/** Position to send back as `since` (changes covered by this answer). */
	cursor: LongPollCursor.optional(),
	/**
	 * Values a website action changed for a listed player on this server (a
	 * rebirth): the same dot-path patches as a batch answer's `hot`, applied
	 * before `notices`. Absent when there are none.
	 */
	hot: z.record(SteamId64, FlatValues).optional(),
	/**
	 * Notices a website action (`economy.rebirth`) or a held event applied
	 * later (its own notices, then `counters.settled`) raised for a listed
	 * player on this server, shaped like a batch answer's notices. Each is in
	 * one answer only; show it once per eventId + kind like a batch notice.
	 * Absent when there are none.
	 */
	notices: z.array(NoticeSchema).optional(),
	/** Every listed SteamID with a session on the calling server: section → rev. */
	revs: PlayerSectionRevs,
	serverTime: UnixSeconds,
	/**
	 * The published plugin build (the bootstrap `version` section). A change
	 * wakes held calls; the plugin refetches the bootstrap when it differs.
	 */
	version: VersionSection.optional(),
	wait: LongPollHeld.optional(),
});
export type RevsResponse = z.infer<typeof RevsResponseSchema>;

/* --------------------------------- rcon ----------------------------------- */

/** Query of `GET /rcon`. */
export const RconClaimQuerySchema = z.object({ wait: LongPollWait });
export type RconClaimQuery = z.infer<typeof RconClaimQuerySchema>;

/** A queued console command, claimed (marked issued) as the answer is sent. */
export const RconClaimItemSchema = z.object({
	command: z.string().min(1).max(2000),
	id: ObjectIdString,
});

export const RconClaimResponseSchema = z.object({
	/** Oldest first; empty when `wait` passed without a command. */
	items: z.array(RconClaimItemSchema).max(LONG_POLL.maxRconCommands),
	wait: LongPollHeld.optional(),
});
export type RconClaimResponse = z.infer<typeof RconClaimResponseSchema>;
