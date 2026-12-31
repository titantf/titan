// Sends the result of a round of Hold the Beat (#210) until the server answers:
// it waits RHYTHM_GRACE_MS for it, so a restart of the server or a connection
// that is away for a moment does not cost the coins of the round.
import { RHYTHM_GRACE_MS } from "@hype/contracts/rhythm-rules";

import { ApiError, outcomeUncertain } from "@/lib/api-client";

/** Tries for one result; the server takes twenty a minute. */
export const SEND_TRIES = 18;
/** Between two tries, so the last one is as late as the server still waits. */
export const SEND_WAIT_MS = RHYTHM_GRACE_MS / SEND_TRIES;

/** Whether the same result can still be taken when it is sent again. */
const mayWork = (error: unknown): boolean =>
	outcomeUncertain(error) ||
	(error instanceof ApiError &&
		(error.status >= 500 ||
			error.code === "TOO_EARLY" ||
			error.code === "IN_PROGRESS"));

const wait = (ms: number) =>
	new Promise<void>((resolve) => {
		setTimeout(resolve, ms);
	});

/** Runs `send` again while it can still work; throws the last error. */
export async function sendResult<T>(
	send: () => Promise<T>,
	sleep: (ms: number) => Promise<void> = wait,
	tries = SEND_TRIES
): Promise<T> {
	try {
		return await send();
	} catch (error) {
		if (tries <= 1 || !mayWork(error)) {
			throw error;
		}
	}
	await sleep(SEND_WAIT_MS);
	return sendResult(send, sleep, tries - 1);
}
