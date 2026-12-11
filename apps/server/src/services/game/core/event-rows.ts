// The `GameEvent` idempotency row (ARCHITECTURE.md §5.3): the fields every
// stored event carries, its retention dates, and the terminal (rejected /
// expired) rows written outside any transaction.
import { GameEventModel } from "@hype/db";
import type {
	EventEnvelope,
	EventResult,
	Retention,
} from "@hype/game-contract";
import {
	LIMITS,
	RETENTION_BY_CLASS,
	UNIX_SECONDS_MAX,
} from "@hype/game-contract";

import type { BatchState } from "./batch-state";
import { isDuplicateKey } from "./errors";
import { payloadHash, terminalPayload } from "./event-payload";
import { DAY_MS, HOUR_MS } from "./rate-windows";
import { answerExisting, findStoredRow } from "./stored-answers";
import type { ObjectId } from "./types";

/** A whole Unix-seconds value inside the contract's range. */
export const isUnixSeconds = (seconds: number): boolean =>
	Number.isSafeInteger(seconds) && seconds >= 0 && seconds <= UNIX_SECONDS_MAX;

/** A date for a Unix-seconds value, or `fallback` outside the contract's range. */
export const unixDate = (seconds: number, fallback: Date): Date =>
	isUnixSeconds(seconds) ? new Date(seconds * 1000) : fallback;

/**
 * Idempotency rows outlive the accept window: anchored on the later of
 * `receivedAt` and `occurredAt` (future skew), and kept at least one day
 * longer than `maxPastSeconds`, so a resend can never be neither a duplicate
 * nor expired.
 */
export function retentionDates(
	retention: Retention,
	receivedAt: Date,
	occurredAt: Date = receivedAt
) {
	const days = Math.max(retention.days, LIMITS.idempotencyRetentionDays + 1);
	// An Invalid Date (NaN) never anchors the expiry.
	const occurred = occurredAt.getTime();
	const anchor = Number.isFinite(occurred)
		? Math.max(receivedAt.getTime(), occurred)
		: receivedAt.getTime();
	return {
		expiresAt: new Date(anchor + days * DAY_MS),
		payloadUntil:
			retention.payloadHours === null
				? null
				: new Date(receivedAt.getTime() + retention.payloadHours * HOUR_MS),
	};
}

/** Envelope fields a stored row copies. */
type RowEnvelope = Pick<
	EventEnvelope,
	"id" | "prevSeq" | "seq" | "sessionId" | "steamId" | "type" | "v"
>;

interface RowInput {
	class: string;
	gapSkipped?: boolean;
	hash: string;
	occurredAt: Date;
	retention: Retention;
	userId?: ObjectId | null;
}

/** The fields an applied and a terminal `GameEvent` row share. */
export function eventRowFields(
	b: Pick<BatchState, "install" | "receivedAt" | "server">,
	env: RowEnvelope,
	row: RowInput
) {
	const { expiresAt, payloadUntil } = retentionDates(
		row.retention,
		b.receivedAt,
		row.occurredAt
	);
	return {
		bootId: b.install.bootId,
		class: row.class,
		durationMs: 0,
		eventId: env.id,
		expiresAt,
		gapSkipped: row.gapSkipped || undefined,
		installId: b.install.installId,
		occurredAt: row.occurredAt,
		payloadHash: row.hash,
		payloadUntil,
		prevSeq: env.prevSeq,
		receivedAt: b.receivedAt,
		seq: env.seq,
		serverId: b.server._id,
		sessionId: env.sessionId,
		steamId: env.steamId,
		type: env.type,
		userId: row.userId ?? undefined,
		v: env.v,
	};
}

interface TerminalInput {
	class: string;
	code?: string;
	extra?: Record<string, unknown>;
	gapSkipped?: boolean;
	hash: string;
	message?: string;
	retention: Retention;
	status: "rejected" | "expired";
	userId?: ObjectId | null;
}

/**
 * Store a rejected/expired event (single-document insert outside any
 * transaction). Every event gets a terminal answer: when the full row can not
 * be stored for any reason but a duplicate key, the row is stored again
 * without payload and extra (the hash still answers replays).
 */
export async function storeTerminal(
	b: BatchState,
	env: RowEnvelope & Pick<EventEnvelope, "occurredAt" | "payload">,
	input: TerminalInput
): Promise<EventResult> {
	const doc = {
		...eventRowFields(b, env, {
			...input,
			occurredAt: unixDate(env.occurredAt, b.receivedAt),
		}),
		code: input.code,
		extra: input.extra,
		message: input.message?.slice(0, 500),
		payload: terminalPayload(env.payload),
		status: input.status,
	};
	try {
		await GameEventModel.create(doc).catch(async (error: unknown) => {
			if (isDuplicateKey(error)) {
				throw error;
			}
			b.log(
				`[game] terminal row of ${env.id} not storable; storing it without payload`,
				error
			);
			await GameEventModel.create({
				...doc,
				extra: undefined,
				payload: undefined,
			});
		});
	} catch (error) {
		if (!isDuplicateKey(error)) {
			throw error;
		}
		const row = await findStoredRow(b.install.installId, env.seq);
		if (row) {
			return answerExisting(env.id, row, input.hash, b.install.bootId);
		}
		throw error;
	}
	b.terminal.add(env.seq);
	return {
		...(input.code ? { code: input.code } : {}),
		id: env.id,
		...(input.message ? { message: input.message } : {}),
		status: input.status,
	};
}

/** Store a malformed event whose id/seq are still usable (keeps the chain moving). */
export async function storeInvalidEnvelope(
	b: BatchState,
	raw: Record<string, unknown>,
	seq: number,
	id: string,
	message: string
): Promise<EventResult> {
	// The raw time only when it is a valid Unix-seconds value: anything else
	// (1e20, MAX_SAFE_INTEGER, negative) would be an Invalid Date.
	const rawAt =
		typeof raw.occurredAt === "number"
			? Math.floor(raw.occurredAt)
			: Number.NaN;
	const occurredAt = isUnixSeconds(rawAt)
		? rawAt
		: Math.floor(b.receivedAt.getTime() / 1000);
	const existing = await findStoredRow(b.install.installId, seq);
	const hash = payloadHash(raw);
	if (existing) {
		return answerExisting(id, existing, hash, b.install.bootId);
	}
	return storeTerminal(
		b,
		{
			id,
			occurredAt,
			payload: undefined as unknown as Record<string, unknown>,
			prevSeq: typeof raw.prevSeq === "number" ? raw.prevSeq : null,
			seq,
			sessionId: null,
			steamId: null,
			type: typeof raw.type === "string" ? raw.type.slice(0, 64) : "invalid",
			v: 1,
		},
		{
			class: "invalid",
			code: "INVALID_ENVELOPE",
			hash,
			message,
			retention: RETENTION_BY_CLASS.debug,
			status: "rejected",
		}
	);
}
