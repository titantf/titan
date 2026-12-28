// Request side of `POST /events:batch` (§5.1): the `server` block, the batch
// shell, and one event envelope validated per event.
import { z } from "zod";

import { EventId, Seq, SteamId64, UnixSeconds, Uuid } from "../common";
import { LIMITS } from "./limits";
import { payloadStorageProblem, toWellFormedJson } from "./payload-storage";

/** `server` block of a batch. */
export const BatchServerInfoSchema = z.object({
	/** Boot id (UUID generated at every plugin load). */
	bootId: Uuid,
	/** Install id (UUID stored in the plugin's SQLite `kv`). */
	installId: Uuid,
	map: z.string().max(128).default(""),
	pluginVersion: z.string().max(64).default(""),
});
export type BatchServerInfo = z.infer<typeof BatchServerInfoSchema>;

/**
 * One batch per install and lane is applied at a time. `press`: what a player
 * just did (a reroll, an opened crate), so it does not wait for the batch with
 * everybody's counters. The plugin never has one player's events in both.
 */
export const BatchLaneSchema = z.enum(["main", "press"]);
export type BatchLane = z.infer<typeof BatchLaneSchema>;

/**
 * Shell of `POST /events:batch`. Only a malformed shell is a 400; each event is
 * then validated individually against `EventEnvelopeSchema`.
 */
export const BatchRequestShellSchema = z.object({
	events: z
		.array(z.record(z.string(), z.unknown()))
		.max(LIMITS.maxEventsPerBatch),
	lane: BatchLaneSchema.default("main"),
	server: BatchServerInfoSchema,
});
export type BatchRequestShell = z.infer<typeof BatchRequestShellSchema>;

/** One event of a batch (§5.1). */
export const EventEnvelopeSchema = z.object({
	/** `<installId>:<seq>`; must match `server.installId` and `seq`. */
	id: EventId,
	/** Unix seconds (API-synced monotonic clock of the plugin). */
	occurredAt: UnixSeconds,
	/** Any JSON object MongoDB can store (`payloadStorageProblem`); lone surrogates become U+FFFD. */
	payload: z
		.record(z.string(), z.unknown())
		.superRefine((payload, ctx) => {
			const problem = payloadStorageProblem(payload);
			if (problem) {
				ctx.addIssue({
					code: "custom",
					message: `Unstorable payload: ${problem}`,
				});
			}
		})
		.transform((payload) => toWellFormedJson(payload)),
	/** Previous seq of the same steamId on this install (`null` = first of the chain). */
	prevSeq: Seq.nullable(),
	seq: Seq,
	/** Connection-scoped session (`<installId>:<seq of session.start>`); null for server-scoped types. */
	sessionId: EventId.nullable(),
	/** Acting player; null for server-scoped types. */
	steamId: SteamId64.nullable(),
	type: z.string().min(3).max(64),
	/** Payload schema version of this type. */
	v: z.number().int().min(1).max(1000),
});
export type EventEnvelope = z.infer<typeof EventEnvelopeSchema>;
