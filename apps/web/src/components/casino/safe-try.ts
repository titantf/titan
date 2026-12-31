import {
	type ReplayOptions,
	withReplay,
} from "@/components/arcade/fortune/fortune-replay";
import { api } from "@/lib/api-client";
import { type AttemptKeys, sendAttempt } from "@/lib/attempt-keys";
import type { TryCodeResult } from "./types";

/** One code on one safe. */
export interface Attempt {
	code: number;
	safeId: string;
}

/**
 * Tries a code. Without an answer it is sent again with the same key, so the
 * player learns how the first try went and never pays for a second one.
 */
export const sendTry = (
	keys: AttemptKeys,
	{ code, safeId }: Attempt,
	options?: ReplayOptions
): Promise<TryCodeResult> =>
	sendAttempt(keys, { code, safeId }, (attempt) =>
		withReplay(
			(idempotencyKey) =>
				api.post<TryCodeResult>(
					"/api/casino/safe/try",
					{ code, safeId },
					{ idempotencyKey }
				),
			{ ...options, newKey: () => attempt.idempotencyKey }
		)
	);
