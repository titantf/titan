import { afterEach, describe, expect, test } from "bun:test";

import { NONCE_KEY, PingBlockedError, probe, withNonce } from "./probe";
import { PING_FILE, REGION_PING_POINTS } from "./regions";

/**
 * What ad and tracker blockers' default lists (EasyList, EasyPrivacy, the
 * uBlock filters) look for in a request's path and query. EasyPrivacy's
 * `/ping.gif?` rule blocked the first ping file for every uBlock Origin,
 * Brave and Firefox strict user (#942). The new address was checked against
 * those lists with a real filter engine (19 Dec 2026); this keeps the next
 * rename from walking back into them.
 */
const TRACKING_WORDS =
	/ping|pixel|beacon|track|collect|analytic|telemetry|metric|stat|log|count|hit|event|impression|click|spacer|1x1|utm_|\.gif|\.png/i;

const realFetch = globalThis.fetch;

function fakeFetch(
	answer: (init: RequestInit | undefined) => Promise<Response>
): void {
	globalThis.fetch = ((_url: string, init?: RequestInit) =>
		answer(init)) as unknown as typeof fetch;
}

afterEach(() => {
	globalThis.fetch = realFetch;
});

describe("ping point addresses", () => {
	test("no word blockers look for in the file or the nonce", () => {
		expect(PING_FILE).not.toMatch(TRACKING_WORDS);
		expect(NONCE_KEY).not.toMatch(TRACKING_WORDS);
		for (const point of Object.values(REGION_PING_POINTS)) {
			const url = new URL(withNonce(point.target));
			expect(url.pathname).toBe(PING_FILE);
			expect(`${url.pathname}${url.search}`).not.toMatch(TRACKING_WORDS);
			expect([...url.searchParams.keys()]).toEqual([NONCE_KEY]);
		}
	});
});

describe("probe", () => {
	test("answers are timed, one per try", async () => {
		fakeFetch(() => Promise.resolve(new Response(null)));
		const times = await probe("https://x.test/healthz.txt", { tries: 3 });
		expect(times).toHaveLength(3);
	});

	test("a request the browser refuses reads as blocked", async () => {
		fakeFetch(() => Promise.reject(new TypeError("Failed to fetch")));
		await expect(probe("https://x.test/healthz.txt")).rejects.toBeInstanceOf(
			PingBlockedError
		);
	});

	test("a ping point that never answers times out, not blocked", async () => {
		fakeFetch(
			(init) =>
				new Promise((_resolve, reject) => {
					init?.signal?.addEventListener("abort", () =>
						reject(new DOMException("aborted", "AbortError"))
					);
				})
		);
		const error = await probe("https://x.test/healthz.txt", {
			timeoutMs: 5,
			tries: 1,
		}).catch((e: unknown) => e);
		expect(error).toBeInstanceOf(Error);
		expect(error).not.toBeInstanceOf(PingBlockedError);
	});
});
