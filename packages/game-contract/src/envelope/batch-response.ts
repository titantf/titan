// Response side of `POST /events:batch` (§5.2): one result per event, the
// notices raised, and the hot values, revs and seq floor the plugin syncs.
import { z } from "zod";

import { SteamId64, UnixSeconds } from "../common";
import {
	ApiTuningSchema,
	FlatValues,
	PlayerSectionRevs,
	SeqFloor,
} from "./plugin-sync";
import { EVENT_STATUSES, STORED_STATUSES } from "./statuses";

export const EventResultSchema = z.object({
	code: z.string().optional(),
	id: z.string(),
	message: z.string().optional(),
	/** Only for `duplicate`: the stored status of the first processing. */
	original: z.enum(STORED_STATUSES).optional(),
	result: z.unknown().optional(),
	/** Only for `retry`: earliest useful retry. */
	retryAfterMs: z.number().int().min(0).optional(),
	status: z.enum(EVENT_STATUSES),
});
export type EventResult = z.infer<typeof EventResultSchema>;

export const NoticeSchema = z.object({
	data: z.unknown(),
	/**
	 * Event that raised it. A `duplicate` answer shortly after the first
	 * processing replays the stored notices (the first response may have been
	 * lost); the plugin shows a notice once per eventId + kind.
	 */
	eventId: z.string().optional(),
	kind: z.string(),
	steamId: SteamId64.nullable(),
});
export type Notice = z.infer<typeof NoticeSchema>;

export const BatchResponseSchema = z.object({
	config: ApiTuningSchema.optional(),
	/** Small changed values per player as dot-path patches (`wallet.credits` → "125050"). */
	hot: z.record(z.string(), FlatValues),
	notices: z.array(NoticeSchema),
	/** In request order. */
	results: z.array(EventResultSchema),
	/** Section revs that changed beyond `hot` (refetch sections whose rev is higher). */
	revs: PlayerSectionRevs,
	/**
	 * Highest seq the server stored for this install. A plugin whose local seq
	 * is below it (VM snapshot restore, lost SQLite commits) raises its
	 * sequence above it so new events never reuse a stored id.
	 */
	seqFloor: SeqFloor.optional(),
	serverTime: UnixSeconds,
});
export type BatchResponse = z.infer<typeof BatchResponseSchema>;
