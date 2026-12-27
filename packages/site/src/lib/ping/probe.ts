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

/**
 * The query key of the nonce. Neutral on purpose: blockers match keys such as
 * `?h=`, `?rid=` or `utm_` after tracking-like paths (#942).
 */
export const NONCE_KEY = "n";

/**
 * The browser refused the request before it left: an ad or tracker blocker,
 * a browser's tracking protection, or a network that drops the address. A
 * ping point that is only slow times out instead.
 */
export class PingBlockedError extends Error {
	constructor(
		message = "The browser or an extension blocked the ping point",
		options?: ErrorOptions
	) {
		super(message, options);
		this.name = "PingBlockedError";
	}
}

/**
 * A fresh address per try, so no cache between here and there can answer.
 * Digits only: random letters now and then spell a word blockers look for
 * ("hit").
 */
export function withNonce(target: string): string {
	const url = new URL(target);
	url.searchParams.set(NONCE_KEY, String(Math.floor(Math.random() * 1e12)));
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
 * point does not answer at all (the warm-up fails) or the caller aborts; with
 * `PingBlockedError` when the browser refused the request outright.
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
	try {
		await roundTrip(target, timeoutMs * 2, signal);
	} catch (error) {
		// fetch rejects with a TypeError when the request never left (blocked,
		// or refused by the network); a timeout or the caller rejects with an
		// AbortError instead.
		if (error instanceof TypeError && !signal?.aborted) {
			throw new PingBlockedError(undefined, { cause: error });
		}
		throw error;
	}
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
