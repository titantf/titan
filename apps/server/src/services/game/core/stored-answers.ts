// Answers for events that were already processed (ARCHITECTURE.md §5.2): the
// stored `GameEvent` row of an `(installId, seq)` decides `duplicate`,
// `CONFLICT` or `SEQ_REWIND`, and a lost response's notices are replayed.
import { GameEventModel } from "@hype/db";
import type { EventEnvelope, EventResult } from "@hype/game-contract";

import type { BatchState, StoredRow } from "./batch-state";

/** The stored row of one seq of an install (null when none). */
export async function findStoredRow(
	installId: string,
	seq: number
): Promise<StoredRow | null> {
	const row = await GameEventModel.findOne({ installId, seq }).lean();
	return (row as StoredRow | null) ?? null;
}

/**
 * Stored rows of `seqs` for an install (one read for a whole batch; the
 * payload is not needed to answer a duplicate).
 */
export async function loadStoredRows(
	installId: string,
	seqs: readonly number[]
): Promise<Map<number, StoredRow>> {
	const rows = seqs.length
		? await GameEventModel.find(
				{ installId, seq: { $in: [...new Set(seqs)] } },
				{
					appliedAt: 1,
					bootId: 1,
					code: 1,
					message: 1,
					notices: 1,
					payloadHash: 1,
					result: 1,
					seq: 1,
					status: 1,
				}
			).lean()
		: [];
	return new Map(
		rows.map((row) => [row.seq as number, row as unknown as StoredRow])
	);
}

/** How long after the first processing a duplicate replays its notices. */
export const NOTICE_REPLAY_MS = 10 * 60_000;

/** Answer for an id that was already processed (§5.2). */
export function answerExisting(
	id: string,
	row: StoredRow,
	hash: string,
	bootId?: string
): EventResult {
	if (
		row.payloadHash !== hash &&
		row.bootId &&
		bootId &&
		row.bootId !== bootId
	) {
		// A newer boot reused a stored seq (snapshot restore / lost commits):
		// the batch response's `seqFloor` makes the plugin skip past it.
		return {
			code: "SEQ_REWIND",
			id,
			message: "This seq was already used by an earlier boot of this install",
			status: "rejected",
		};
	}
	if (row.payloadHash !== hash) {
		return {
			code: "CONFLICT",
			id,
			message: "Same event id with a different body",
			status: "rejected",
		};
	}
	return {
		...(row.code ? { code: row.code } : {}),
		...(row.message ? { message: row.message } : {}),
		id,
		original: row.status,
		result: row.result ?? undefined,
		status: "duplicate",
	};
}

/**
 * Notices of an applied event whose response was lost: replayed with the
 * `duplicate` answer of a re-send shortly after (the plugin dedupes by
 * eventId + kind, so a notice is never shown twice).
 */
function replayNotices(
	b: BatchState,
	id: string,
	row: StoredRow,
	answer: EventResult
): EventResult {
	if (
		answer.status === "duplicate" &&
		row.status === "applied" &&
		row.notices?.length &&
		row.appliedAt &&
		b.receivedAt.getTime() - new Date(row.appliedAt).getTime() <=
			NOTICE_REPLAY_MS
	) {
		for (const n of row.notices) {
			b.notices.push({ ...n, eventId: n.eventId ?? id });
		}
	}
	return answer;
}

/**
 * Answer a re-sent event of this batch from its stored row: its session
 * counts as seen and a lost response's notices are replayed.
 */
export function answerStored(
	b: BatchState,
	env: Pick<EventEnvelope, "id" | "sessionId">,
	row: StoredRow,
	hash: string
): EventResult {
	if (env.sessionId) {
		b.sessionIds.add(env.sessionId);
	}
	return replayNotices(
		b,
		env.id,
		row,
		answerExisting(env.id, row, hash, b.install.bootId)
	);
}
