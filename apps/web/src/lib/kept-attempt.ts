import { newIdempotencyKey } from "@/lib/api-client";

/** What was sent last and the key of that attempt, kept with its draft. */
export interface KeptAttempt {
	key: string;
	payload: string;
}

/**
 * The attempt that sends `payload`. A form that keeps it with its draft
 * (`useKeptDraft`) sends the same thing with the same key, also after a lost
 * answer and a refresh, so nothing is made or paid twice. Something else is a
 * new attempt.
 */
export function attemptFor(
	kept: KeptAttempt | null,
	payload: unknown,
	newKey: () => string = newIdempotencyKey
): KeptAttempt {
	const text = JSON.stringify(payload);
	return kept?.payload === text ? kept : { key: newKey(), payload: text };
}
