// A deploy restarts the API container: for a few seconds its address refuses
// connections or does not resolve yet. Server-side reads wait that out instead
// of failing the whole page render with a 500.

/** Connection errors of an API that is restarting (never an HTTP answer). */
const RESTART_CODES = new Set([
	"EAI_AGAIN",
	"ECONNREFUSED",
	"ECONNRESET",
	"ENOTFOUND",
	"UND_ERR_SOCKET",
]);

/** Waits between tries: about 11 seconds in all, longer than a restart. */
export const RESTART_WAITS_MS: readonly number[] = [
	250, 500, 1000, 2000, 3000, 4000,
];

/**
 * The waits of this process: none during `next build`, where no API runs at
 * all, so every static page would wait the full 11 seconds for nothing.
 */
export function restartWaits(
	phase: string | undefined = process.env.NEXT_PHASE
): readonly number[] {
	return phase === "phase-production-build" ? [] : RESTART_WAITS_MS;
}

/** Whether `fetch` failed because nothing answered (not an HTTP error). */
export function isRestartError(error: unknown): boolean {
	if (!(error instanceof TypeError)) {
		return false;
	}
	const { cause } = error as { cause?: { code?: unknown } };
	return typeof cause?.code === "string" && RESTART_CODES.has(cause.code);
}

/**
 * HTTP answers that mean "briefly unavailable": the API's 503s (its database
 * restarting, DATABASE_UNAVAILABLE, with Retry-After) and a proxy's 502/504.
 */
const BUSY_STATUSES = new Set([502, 503, 504]);

/** Busy answers are waited out for at most this long in all (a page render). */
export const BUSY_BUDGET_MS = 4000;

/** Whether a request may be sent again without side effects. */
export function isRepeatable(init?: RequestInit): boolean {
	const method = (init?.method ?? "GET").toUpperCase();
	return method === "GET" || method === "HEAD";
}

const pause = (ms: number) =>
	new Promise<void>((resolve) => {
		setTimeout(resolve, ms);
	});

/**
 * Runs `send` and, while the API is restarting, tries again after each of
 * `waits`. Any other error, and the last restart error, is thrown as is. A
 * busy answer (502/503/504) is tried again while the waits fit in
 * `busyBudget`; after that it is returned as is.
 */
export async function throughRestart(
	send: () => Promise<Response>,
	waits: readonly number[] = restartWaits(),
	sleep: (ms: number) => Promise<void> = pause,
	busyBudget: number = BUSY_BUDGET_MS
): Promise<Response> {
	const [wait, ...rest] = waits;
	let res: Response;
	try {
		res = await send();
	} catch (error) {
		if (wait === undefined || !isRestartError(error)) {
			throw error;
		}
		await sleep(wait);
		return throughRestart(send, rest, sleep, busyBudget);
	}
	if (
		wait === undefined ||
		wait > busyBudget ||
		!BUSY_STATUSES.has(res.status)
	) {
		return res;
	}
	await res.body?.cancel();
	await sleep(wait);
	return throughRestart(send, rest, sleep, busyBudget - wait);
}
