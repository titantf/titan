/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { checkApiReady } from "./health";

const fakeFetch = (
	respond: (url: string, signal?: AbortSignal | null) => Promise<Response>
) =>
	((input: string | URL | Request, init?: RequestInit) =>
		respond(String(input), init?.signal)) as typeof fetch;

describe("checkApiReady", () => {
	test("ready when the API answers /readyz with 200 (trailing slash ok)", async () => {
		const urls: string[] = [];
		const ok = fakeFetch((url) => {
			urls.push(url);
			return Promise.resolve(new Response("ready"));
		});
		expect(await checkApiReady("http://api:3000/", ok)).toEqual({
			detail: "ready",
			ready: true,
		});
		expect(urls).toEqual(["http://api:3000/readyz"]);
	});

	test("not ready on a 503, a timeout or a refused connection", async () => {
		const down = fakeFetch(() =>
			Promise.resolve(new Response("not ready: database", { status: 503 }))
		);
		expect(await checkApiReady("http://api:3000", down)).toEqual({
			detail: "api 503",
			ready: false,
		});
		// Never answers: the 100 ms budget aborts it.
		const hang = fakeFetch(
			(_url, signal) =>
				new Promise((_resolve, reject) => {
					signal?.addEventListener("abort", () => reject(signal.reason));
				})
		);
		const started = Date.now();
		const slow = await checkApiReady("http://api:3000", hang, 100);
		expect(slow.ready).toBe(false);
		expect(slow.slow).toBe(true);
		expect(Date.now() - started).toBeLessThan(1000);
		const refused = await checkApiReady("http://127.0.0.1:1");
		expect(refused.ready).toBe(false);
		expect(refused.slow).toBeUndefined();
	});
});
