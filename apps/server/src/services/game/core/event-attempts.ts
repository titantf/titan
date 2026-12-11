// `GameEventAttempt`: per-event bookkeeping across retries (ARCHITECTURE.md
// §5.3), kept two days. It remembers when the server first saw an event and
// how often its handler failed unexpectedly.
import { GameEventAttemptModel } from "@hype/db";
import type { EventEnvelope } from "@hype/game-contract";

import type { BatchState } from "./batch-state";
import { DAY_MS } from "./rate-windows";

const attemptKey = (b: BatchState, env: Pick<EventEnvelope, "seq">) => ({
	installId: b.install.installId,
	seq: env.seq,
});

const attemptExpiry = (b: BatchState) =>
	new Date(b.receivedAt.getTime() + 2 * DAY_MS);

/**
 * When the server first received this event (upserted once). Retry windows
 * (corroboration, referenced presence) start here, not at `occurredAt`, so a
 * backlog replayed after an outage gets the same chances as live traffic.
 */
export async function firstSeen(
	b: BatchState,
	env: Pick<EventEnvelope, "seq">
): Promise<Date> {
	const doc = await GameEventAttemptModel.findOneAndUpdate(
		attemptKey(b, env),
		{
			$setOnInsert: {
				expiresAt: attemptExpiry(b),
				firstSeenAt: b.receivedAt,
			},
		},
		{ returnDocument: "after", upsert: true }
	).lean();
	return doc?.firstSeenAt ?? b.receivedAt;
}

/** Count one unexpected failure; returns the attempts so far. */
export async function countAttempt(
	b: BatchState,
	env: Pick<EventEnvelope, "seq">,
	message: string
): Promise<number> {
	const doc = await GameEventAttemptModel.findOneAndUpdate(
		attemptKey(b, env),
		{
			$inc: { attempts: 1 },
			$set: {
				expiresAt: attemptExpiry(b),
				lastError: message.slice(0, 500),
			},
		},
		{ returnDocument: "after", upsert: true }
	).lean();
	return doc?.attempts ?? 1;
}
