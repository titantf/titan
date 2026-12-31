/**
 * Idempotency-Keys per purchase/submit *attempt* (one shared implementation
 * for every web form and dialog).
 *
 * An attempt is a scope (`buy:<itemId>`, `cart:<recipient>`, `accept`…) plus
 * the payload being sent. Retrying the same attempt — after a network error,
 * a timeout, `OUTCOME_UNKNOWN`, a double click — reuses its key, so the
 * server replays the first result instead of acting twice. A different
 * payload in the same scope (the cart changed, the form was edited) is a new
 * attempt with a fresh key, so it can never replay an older, different
 * purchase. A success, or an answer after which the same key can never
 * succeed (`attemptFinished`: a 4xx such as `IDEMPOTENT_REPLAY_UNAVAILABLE`
 * or `INSUFFICIENT_FUNDS`), retires the key.
 *
 * The keys of the hooks also outlive their component: the same attempt from
 * the next page, or after a reload, goes out with the key of the one that got
 * no answer (@hype/contracts/unanswered-keys).
 */
import { useRef } from "react";

import {
	attemptFinished,
	newAttemptKey,
	newIdempotencyKey,
} from "@/lib/api-client";

export interface AttemptKeys {
	/** Forget every attempt. */
	clear: () => void;
	/** The attempt in `scope` succeeded: the next one gets a fresh key. */
	done: (scope: string) => void;
	/** Key for `scope` and `payload` (same pair → same key until retired). */
	keyFor: (scope: string, payload?: unknown) => string;
	/** After a failure: retire the key when retrying it cannot succeed. Returns true when retired. */
	settle: (scope: string, error: unknown) => boolean;
}

/**
 * Plain store behind the hooks (unit-tested). `newKey` gets the scope and the
 * payload as text.
 */
export function createAttemptKeys(
	newKey: (attempt: string) => string = newIdempotencyKey
): AttemptKeys {
	const attempts = new Map<string, { key: string; payload: string }>();
	return {
		clear: () => attempts.clear(),
		done: (scope) => {
			attempts.delete(scope);
		},
		keyFor(scope, payload) {
			const serialized = JSON.stringify(payload ?? null);
			const current = attempts.get(scope);
			if (current?.payload === serialized) {
				return current.key;
			}
			const key = newKey(`${scope}\n${serialized}`);
			attempts.set(scope, { key, payload: serialized });
			return key;
		},
		settle(scope, error) {
			if (!attemptFinished(error)) {
				return false;
			}
			attempts.delete(scope);
			return true;
		},
	};
}

/** Several concurrent attempts (one per item, recipient…) for a component. */
export function useAttemptKeys(): AttemptKeys {
	const ref = useRef<AttemptKeys | null>(null);
	ref.current ??= createAttemptKeys(newAttemptKey);
	return ref.current;
}

const SINGLE = "attempt";

/**
 * Sends `payload` with the key of its attempt. Without an answer the key
 * stays, so the next press repeats this attempt instead of paying again.
 */
export async function sendAttempt<T>(
	keys: AttemptKeys,
	payload: unknown,
	send: (init: { idempotencyKey: string }) => Promise<T>
): Promise<T> {
	try {
		const answer = await send({
			idempotencyKey: keys.keyFor(SINGLE, payload),
		});
		keys.done(SINGLE);
		return answer;
	} catch (error) {
		keys.settle(SINGLE, error);
		throw error;
	}
}

/** One attempt at a time (a form): `keyFor(body)`, `settle(error)`, `reset()`. */
export function useAttemptKey() {
	const keys = useAttemptKeys();
	return {
		keyFor: (payload: unknown) => keys.keyFor(SINGLE, payload),
		reset: () => keys.done(SINGLE),
		settle: (error: unknown) => keys.settle(SINGLE, error),
	};
}
