import { describe, expect, test } from "bun:test";

import { apiRate, firstEvent, Pacer, timedGet } from "../src/http";

describe("http", () => {
	test("the API rate never passes 5 per second", () => {
		expect(apiRate(50)).toBe(5);
		expect(apiRate(2)).toBe(2);
	});

	test("the pacer spaces requests", async () => {
		let clock = 0;
		const waits: number[] = [];
		const pacer = new Pacer(
			4,
			() => clock,
			(ms) => {
				waits.push(ms);
				clock += ms;
				return Promise.resolve();
			}
		);
		await pacer.wait();
		await pacer.wait();
		await pacer.wait();
		expect(waits).toEqual([250, 250]);
	});

	test("timedGet sends the cookie, keeps redirects and never throws", async () => {
		let sent: Headers | undefined;
		const fake = ((_url: string, init?: RequestInit) => {
			sent = new Headers(init?.headers);
			expect(init?.redirect).toBe("manual");
			return Promise.resolve(
				new Response("", { headers: { location: "/login" }, status: 307 })
			);
		}) as unknown as typeof fetch;
		const answer = await timedGet(
			"https://x.test/a",
			{ accept: "html", cookie: "s=1", timeoutMs: 1000 },
			fake
		);
		expect(sent?.get("cookie")).toBe("s=1");
		expect(answer.status).toBe(307);
		expect(answer.location).toBe("/login");
		const failing = (() =>
			Promise.reject(new TypeError("down"))) as unknown as typeof fetch;
		const down = await timedGet(
			"https://x.test/a",
			{ accept: "json", timeoutMs: 1000 },
			failing
		);
		expect(down).toMatchObject({ error: "TypeError", status: 0 });
	});

	test("an event stream is read to its first event, then closed", async () => {
		let cancelled = false;
		const encoder = new TextEncoder();
		const endless = new ReadableStream<Uint8Array>({
			cancel() {
				cancelled = true;
			},
			start(controller) {
				controller.enqueue(encoder.encode("event: online\ndata: 3"));
				controller.enqueue(encoder.encode("\n\nevent: online\n"));
				// never closed: a live stream
			},
		});
		const fake = (() =>
			Promise.resolve(
				new Response(endless, {
					headers: {
						"content-type": "text/event-stream",
						"x-request-id": "rid-9",
					},
				})
			)) as unknown as typeof fetch;
		const answer = await timedGet(
			"https://x.test/api/live",
			{ accept: "json", timeoutMs: 1000 },
			fake
		);
		expect(answer).toMatchObject({
			requestId: "rid-9",
			status: 200,
			stream: true,
		});
		expect(answer.body).toStartWith("event: online\ndata: 3\n\n");
		expect(cancelled).toBe(true);
	});

	test("a silent stream is given up after the time limit", async () => {
		const silent = new ReadableStream<Uint8Array>({
			start() {
				// never sends: a silent stream
			},
		});
		const started = performance.now();
		expect(await firstEvent(new Response(silent), 50)).toBe("");
		expect(performance.now() - started).toBeLessThan(1000);
	});
});
