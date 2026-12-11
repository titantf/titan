// Checks of one event on its own (ARCHITECTURE.md §5.3 step 5), before any
// transaction: envelope (size, capability, scope, version, payload schema),
// clock (skew, window, deadline, monotonic order) and the per-player chain.
import { GameEventModel } from "@hype/db";
import type { EventEnvelope, GameEventDef } from "@hype/game-contract";
import { LIMITS } from "@hype/game-contract";
import type { z } from "zod";

import type { BatchState } from "./batch-state";
import { GameRejection, GameRetry } from "./errors";
import { payloadBytes } from "./event-payload";
import { hasCapability, steamIdAllowed } from "./trust";

/** Throw `rejected <code>` (stored as rejected). */
export const rejected = (code: string, message?: string): never => {
	throw new GameRejection(code, message);
};

/** Too old, or past its deadline: stored as `expired`, never retried. */
export class Expired extends Error {
	readonly code: string;
	constructor(code: string, message: string) {
		super(message);
		this.code = code;
	}
}

/** The first three issues of a failed parse as `path: message; …`. */
export const formatIssues = (error: z.ZodError): string =>
	error.issues
		.slice(0, 3)
		.map((i) => `${i.path.join(".")}: ${i.message}`)
		.join("; ");

/** Synchronous per-event checks; returns the parsed payload. */
export function checkEnvelope(
	b: BatchState,
	env: EventEnvelope,
	d: GameEventDef
): unknown {
	if (payloadBytes(env.payload) > LIMITS.maxPayloadBytes) {
		rejected("PAYLOAD_TOO_LARGE");
	}
	if (!hasCapability(b.server, d.class)) {
		rejected("FORBIDDEN_TYPE", `Class ${d.class} not allowed for this server`);
	}
	if (d.serverScoped !== (env.steamId === null)) {
		rejected(
			"INVALID_ENVELOPE",
			d.serverScoped
				? "Server-scoped type with a steamId"
				: "Player type without a steamId"
		);
	}
	if (env.steamId !== null && env.sessionId === null) {
		rejected("INVALID_ENVELOPE", "Player event without sessionId");
	}
	if (env.steamId && !steamIdAllowed(b.server, env.steamId)) {
		rejected("DEV_STEAMID_NOT_ALLOWED");
	}
	if (env.v < d.minV || env.v > d.v) {
		rejected("UNSUPPORTED_VERSION", `Supported: ${d.minV}..${d.v}`);
	}
	const parsed = d.payload.safeParse(env.payload);
	if (!parsed.success) {
		rejected("INVALID_PAYLOAD", formatIssues(parsed.error));
	}
	return parsed.data;
}

export async function checkClock(
	b: BatchState,
	env: EventEnvelope,
	def: GameEventDef
): Promise<void> {
	const now = b.receivedAt.getTime();
	const t = env.occurredAt * 1000;
	if (t > now + LIMITS.maxFutureSkewSeconds * 1000) {
		// An immediate action stamped in the future (a host clock step) must
		// never apply hours after the click: terminal, not retried.
		if (def.maxLatencyMs !== null) {
			throw new Expired("CLOCK_SKEW", "Immediate event stamped in the future");
		}
		throw new GameRetry(
			"CLOCK_SKEW",
			t - now - LIMITS.maxFutureSkewSeconds * 1000 + 1000,
			"occurredAt is in the future"
		);
	}
	if (t < now - LIMITS.maxPastSeconds * 1000) {
		throw new Expired("EXPIRED", "Older than the server window");
	}
	if (def.maxLatencyMs !== null && now - t > def.maxLatencyMs) {
		throw new Expired("DEADLINE", "Immediate event past its deadline");
	}
	const slack = LIMITS.monotonicSlackSeconds;
	const neighbour = (seq: { $gt: number } | { $lt: number }, order: 1 | -1) =>
		GameEventModel.findOne({
			installId: b.install.installId,
			seq,
			status: "applied",
		})
			.sort({ seq: order })
			.select("occurredAt")
			.lean();
	const [lower, higher] = await Promise.all([
		neighbour({ $lt: env.seq }, -1),
		neighbour({ $gt: env.seq }, 1),
	]);
	if (lower && t < lower.occurredAt.getTime() - slack * 1000) {
		rejected("CLOCK_REGRESSION", "Older than the previous accepted event");
	}
	if (higher && t > higher.occurredAt.getTime() + slack * 1000) {
		rejected("CLOCK_REGRESSION", "Newer than the next accepted event");
	}
	if (
		!lower &&
		t < b.install.firstSeenAt.getTime() - LIMITS.firstSeenSlackSeconds * 1000
	) {
		rejected("CLOCK_REGRESSION", "Predates the install");
	}
}

/** Per-player chain (§5.3): the predecessor must be terminal. Returns gapSkipped. */
export async function checkChain(
	b: BatchState,
	env: EventEnvelope
): Promise<boolean> {
	if (env.prevSeq === null || b.terminal.has(env.prevSeq)) {
		return false;
	}
	if (env.prevSeq >= env.seq) {
		rejected("INVALID_ENVELOPE", "prevSeq must be lower than seq");
	}
	const prev =
		b.stored?.has(env.prevSeq) ||
		(await GameEventModel.exists({
			installId: b.install.installId,
			seq: env.prevSeq,
		}));
	if (prev) {
		return false;
	}
	if (
		b.receivedAt.getTime() - env.occurredAt * 1000 >
		LIMITS.gapEscapeSeconds * 1000
	) {
		return true;
	}
	throw new GameRetry("GAP", 2000, `Predecessor ${env.prevSeq} not processed`);
}
