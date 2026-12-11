/**
 * Times round trips from this browser to a ping point: a tiny https address
 * on the same machine as a game server. A browser cannot send the UDP packets
 * the game uses, so the page times the next best thing over the same route.
 *
 * The first request opens the connection (name lookup, TCP and TLS, several
 * round trips) and is thrown away. Every request after it travels on the open
 * connection: one packet out, one back. That is one round trip, the number a
 * player knows as ping.
 */
import { PING_TRIES } from "./grade";

export interface ProbeOptions {
	signal?: AbortSignal;
	/** A try that takes longer counts as lost. */
	timeoutMs?: number;
	/** Timed tries after the warm-up. */
	tries?: number;
}

const DEFAULT_TIMEOUT_MS = 3500;

/** A fresh address per try, so no cache between here and there can answer. */
function withNonce(target: string): string {
	const url = new URL(target);
	url.searchParams.set("t", Math.random().toString(36).slice(2, 10));
	return url.toString();
}

async function roundTrip(
	target: string,
	timeoutMs: number,
	outer?: AbortSignal
): Promise<number> {
	const ctrl = new AbortController();
	const stop = () => ctrl.abort();
	outer?.addEventListener("abort", stop, { once: true });
	const timer = setTimeout(stop, timeoutMs);
	try {
		const started = performance.now();
		// no-cors: the answer is opaque and never read, only timed, so any
		// https address works without CORS headers. No cookies, no referrer.
		await fetch(withNonce(target), {
			cache: "no-store",
			credentials: "omit",
			mode: "no-cors",
			redirect: "follow",
			referrerPolicy: "no-referrer",
			signal: ctrl.signal,
		});
		return performance.now() - started;
	} finally {
		clearTimeout(timer);
		outer?.removeEventListener("abort", stop);
	}
}

/**
 * Round-trip times in ms, one per try that answered. Rejects when the ping
 * point does not answer at all (the warm-up fails) or the caller aborts.
 */
export async function probe(
	target: string,
	{
		signal,
		tries = PING_TRIES,
		timeoutMs = DEFAULT_TIMEOUT_MS,
	}: ProbeOptions = {}
): Promise<number[]> {
	// The warm-up pays for the handshakes; give it longer than a normal try.
	await roundTrip(target, timeoutMs * 2, signal);
	const times: number[] = [];
	for (let i = 0; i < tries; i += 1) {
		if (signal?.aborted) {
			break;
		}
		try {
			// biome-ignore lint/performance/noAwaitInLoops: tries run one after another, or they would delay each other
			times.push(await roundTrip(target, timeoutMs, signal));
		} catch {
			// a lost try: the ones that answer still make a reading
		}
	}
	if (times.length === 0) {
		throw new Error("Ping point did not answer");
	}
	return times;
}
