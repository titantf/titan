// Every numeric limit of the game API (§5, §7, §9): body and batch sizes,
// payload shape, clock windows, presence and session slack, retention and
// per-server request rates. Server, plugin tuning and docs all read these.

export const LIMITS = {
	/** `GET /players:revs` / `POST /players:revs` request size. */
	maxRevsSteamIds: 101,
	/** Max bytes of a `/events:batch` body (checked before parsing → 413). */
	maxBatchBytes: 256 * 1024,
	/** Max events per batch (→ 413). */
	maxEventsPerBatch: 200,
	/** Max bytes of any other request body. */
	maxOtherBodyBytes: 64 * 1024,
	/** Max UTF-8 bytes of one serialised payload (→ rejected PAYLOAD_TOO_LARGE). */
	maxPayloadBytes: 8192,
	/** Max object/array nesting of a payload (→ rejected INVALID_ENVELOPE; BSON stops near 100). */
	maxPayloadDepth: 32,
	/** Events older than this are `expired` (seconds). */
	maxPastSeconds: 14 * 86_400,
	/** Events newer than now + this are `retry CLOCK_SKEW` (seconds). */
	maxFutureSkewSeconds: 120,
	/** Slack of the per-install monotonic `occurredAt` rule (seconds). */
	monotonicSlackSeconds: 120,
	/** First events of a new install may predate `firstSeenAt` by this much (seconds). */
	firstSeenSlackSeconds: 600,
	/** Default deadline of immediate types of the server itself (ms). */
	defaultMaxLatencyMs: 60_000,
	/**
	 * Default deadline of immediate types of a player (ms). The plugin gives up
	 * an action it never sent after 15 s and tells the player it is checking one
	 * it did send; past this the server refuses it, so nothing a player already
	 * gave up on happens up to a minute later (#1467).
	 */
	playerMaxLatencyMs: 20_000,
	/** A chain gap older than this is skipped and audited (seconds). */
	gapEscapeSeconds: 900,
	/** `GameEvent` rows are kept at least this long (days). */
	idempotencyRetentionDays: 14,
	/** Events of a session ended by `session.end` are accepted this long after it (seconds). */
	sessionEndGraceSeconds: 30,
	/** Events may predate their `session.start` by this much (seconds). */
	sessionStartSlackSeconds: 5,
	/** Unknown session ids are retried (not rejected) while the event is younger (seconds). */
	notPresentRetrySeconds: 300,
	/** Presence without heartbeat or batch for this long is closed provisionally (seconds). */
	presenceSweepSeconds: 600,
	/** Private snapshot sections stay visible this long after the session ended (seconds). */
	privateGraceSeconds: 600,
	/** Default `maxAttempts` of a type before an unexpected error becomes `rejected INTERNAL`. */
	defaultMaxAttempts: 20,
	/**
	 * Batches per server and minute. The plugin has one batch in flight and sends
	 * the next as soon as a player's action waits, so a full server sends several
	 * a second. `eventsPerServerPerMinute` bounds what they carry.
	 */
	batchRequestsPerMinute: 600,
	/** Per-server request limits (requests / minute). */
	snapshotRequestsPerMinute: 600,
	revsRequestsPerMinute: 120,
	otherRequestsPerMinute: 300,
	/**
	 * Events per server and minute across all batches, counted when received
	 * (retries included) → HTTP 429 above it.
	 */
	eventsPerServerPerMinute: 6000,
	/** Concurrency of per-player groups inside one batch. */
	groupConcurrency: 4,
	/** Snapshot section loader timeout (ms). */
	sectionTimeoutMs: 2000,
	/** Max open sessions on a server above the reported player count. */
	presenceCorroborationSlack: 2,
	/** `session.start` beyond the corroboration cap is retried this long, then rejected (seconds). */
	presenceUncorroboratedRetrySeconds: 300,
	/** Max counter entries per `counters.delta` event. */
	maxCountersPerEvent: 200,
	/** Max playtime seconds credited per player per wall-clock day. */
	maxPlaytimeSecondsPerDay: 86_400,
	/**
	 * Max base "Time Played" XP (before boosts) per player per UTC day across
	 * all servers (#199). Other XP reasons are not counted.
	 */
	maxTimeXpPerDay: 12_500,
	/** Old token stays valid this long after a rotation (seconds). */
	tokenGraceSeconds: 15 * 60,
} as const;
