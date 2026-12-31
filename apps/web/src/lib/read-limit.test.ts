/// <reference types="bun" />
// A read the API never answers ends in an error after the website's own limit
// (#3477), not after the proxy's 60 seconds and two more tries.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { api, RequestTimeoutError } from "@/lib/api-client";
import { platform, setPlatform } from "@/lib/platform";

const site = platform();
const realSetTimeout = globalThis.setTimeout;
let limits: number[] = [];
let asked = 0;

beforeEach(() => {
	limits = [];
	asked = 0;
	// Every wait is over at once; how long it was meant to be is kept.
	globalThis.setTimeout = ((run: () => void, ms = 0) => {
		limits.push(ms);
		return realSetTimeout(run, 0);
	}) as typeof setTimeout;
	setPlatform({
		...site,
		// Like `fetch`: no answer, until the request is given up.
		fetch: (_path, init) => {
			asked += 1;
			return new Promise((_resolve, reject) => {
				init?.signal?.addEventListener("abort", () =>
					reject(init.signal?.reason)
				);
			});
		},
	});
});

afterEach(() => {
	globalThis.setTimeout = realSetTimeout;
	setPlatform(site);
});

const failureOf = (request: Promise<unknown>) =>
	request.then(
		() => null,
		(error: unknown) => error
	);

describe("a read nobody answers", () => {
	test("ends after 20 s, asked once", async () => {
		const error = await failureOf(api.get("/api/servers"));
		expect(error).toBeInstanceOf(RequestTimeoutError);
		expect(limits).toEqual([20_000]);
		expect(asked).toBe(1);
	});

	test("a file may take 60 s", async () => {
		const error = await failureOf(api.get("/api/commerce/ledger/csv"));
		expect(error).toBeInstanceOf(RequestTimeoutError);
		expect(limits).toEqual([60_000]);
	});

	test("one whose answer stops halfway ends too", async () => {
		setPlatform({
			...site,
			fetch: () =>
				Promise.resolve(
					new Response(
						new ReadableStream<Uint8Array>({
							start: (stream) =>
								stream.enqueue(new TextEncoder().encode('{"servers":[')),
						}),
						{ headers: { "content-type": "application/json" } }
					)
				),
		});
		const error = await failureOf(api.get("/api/servers"));
		expect(error).toBeInstanceOf(RequestTimeoutError);
		expect(limits.at(-1)).toBe(15_000);
	});

	test("a read the caller stops is no timeout", async () => {
		const stop = new AbortController();
		const read = failureOf(
			api.get("/api/servers", undefined, { signal: stop.signal })
		);
		stop.abort();
		expect(await read).not.toBeInstanceOf(RequestTimeoutError);
	});
});
