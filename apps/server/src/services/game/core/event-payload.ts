// An event's payload as the server measures and keeps it (ARCHITECTURE.md
// §5.3): the idempotency hash over the envelope, the size the limit is
// counted in, and the copy a terminal row may store.
import { createHash } from "node:crypto";

import {
	LIMITS,
	payloadStorageProblem,
	toWellFormedJson,
} from "@hype/game-contract";

/** JSON with sorted keys and `undefined` dropped (`null` at the top level). */
function stable(value: unknown): string {
	if (value === undefined) {
		return "null";
	}
	if (value === null || typeof value !== "object") {
		return JSON.stringify(value);
	}
	if (Array.isArray(value)) {
		return `[${value.map(stable).join(",")}]`;
	}
	const obj = value as Record<string, unknown>;
	return `{${Object.keys(obj)
		.filter((k) => obj[k] !== undefined)
		.sort()
		.map((k) => `${JSON.stringify(k)}:${stable(obj[k])}`)
		.join(",")}}`;
}

/** sha256 over type, v, steamId, sessionId, occurredAt, prevSeq and payload (§5.3). */
export function payloadHash(env: {
	occurredAt?: unknown;
	payload?: unknown;
	prevSeq?: unknown;
	sessionId?: unknown;
	steamId?: unknown;
	type?: unknown;
	v?: unknown;
}): string {
	return createHash("sha256")
		.update(
			stable({
				occurredAt: env.occurredAt ?? null,
				payload: env.payload ?? null,
				prevSeq: env.prevSeq ?? null,
				sessionId: env.sessionId ?? null,
				steamId: env.steamId ?? null,
				type: env.type ?? null,
				v: env.v ?? null,
			})
		)
		.digest("hex");
}

/** UTF-8 size of a payload as sent (the unit of `LIMITS.maxPayloadBytes`). */
export function payloadBytes(payload: unknown): number {
	return Buffer.byteLength(JSON.stringify(payload ?? null), "utf8");
}

/** The payload copy a terminal row keeps: only a storable one within the size limit. */
export function terminalPayload(
	payload: unknown
): Record<string, unknown> | undefined {
	if (
		payload === null ||
		typeof payload !== "object" ||
		payloadStorageProblem(payload) !== null ||
		payloadBytes(payload) > LIMITS.maxPayloadBytes
	) {
		return;
	}
	return toWellFormedJson(payload as Record<string, unknown>);
}
