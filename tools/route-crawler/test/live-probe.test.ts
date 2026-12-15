import { describe, expect, test } from "bun:test";

import {
	judgeLive,
	LIVE_PATH,
	liveTimeline,
	probeLive,
	readLive,
} from "../src/live-probe";

/** What the server writes (services/live): ready, then id + heartbeat. */
const READY =
	'retry: 3000\nevent: ready\nid: a\ndata: {"live":"c","resumed":false,"scopes":["public"]}\n\n';
const HEARTBEAT = "id: b\n: hb\n\n";
const STREAM_HEADERS = { "content-type": "text/event-stream" };

const encoder = new TextEncoder();

/** A body that sends `parts` with a pause before each, then ends or stays open. */
function streamOf(
	parts: { delayMs: number; text: string }[],
	end: "close" | "open" | "error"
): ReadableStream<Uint8Array> {
	return new ReadableStream({
		async start(controller) {
			for (const part of parts) {
				await new Promise((resolve) => setTimeout(resolve, part.delayMs));
				controller.enqueue(encoder.encode(part.text));
			}
			if (end === "close") {
				controller.close();
			} else if (end === "error") {
				controller.error(new Error("reset"));
			}
		},
	});
}

const fakeFetch = (response: Response) =>
	((url: URL) => {
		expect(url.pathname).toBe(LIVE_PATH);
		return Promise.resolve(response);
	}) as unknown as typeof fetch;

describe("liveTimeline", () => {
	test("finds ready and the heartbeat after it, also split over chunks", () => {
		const frames = [
			{ atMs: 5, text: READY.slice(0, 20) },
			{ atMs: 9, text: READY.slice(20) },
			{ atMs: 15_000, text: "id: b\n: h" },
			{ atMs: 15_001, text: "b\n\n" },
		];
		expect(liveTimeline(frames)).toEqual({ heartbeatMs: 15_001, readyMs: 9 });
	});

	test("a comment before ready is not the heartbeat", () => {
		const frames = [
			{ atMs: 1, text: ": hello\n\n" },
			{ atMs: 2, text: READY },
		];
		expect(liveTimeline(frames)).toEqual({ heartbeatMs: null, readyMs: 2 });
	});

	test("CRLF line ends count too", () => {
		const frames = [
			{ atMs: 1, text: READY.replaceAll("\n", "\r\n") },
			{ atMs: 2, text: HEARTBEAT.replaceAll("\n", "\r\n") },
		];
		expect(liveTimeline(frames)).toEqual({ heartbeatMs: 2, readyMs: 1 });
	});
});

describe("judgeLive", () => {
	const ok = { ended: false, frames: [{ atMs: 1, text: READY + HEARTBEAT }] };

	test("ready then heartbeat is ok", () => {
		expect(judgeLive(200, "text/event-stream", ok).verdict).toBe("ok");
	});

	test("a status is refused (503 feed down, 429 connect limit)", () => {
		expect(judgeLive(503, "application/json", ok).verdict).toBe("refused");
		expect(judgeLive(429, "application/json", ok).verdict).toBe("refused");
	});

	test("a 200 that is no event stream is named", () => {
		expect(judgeLive(200, "text/html", ok).verdict).toBe("not-a-stream");
	});

	test("nothing in time is a buffering proxy, an end is a cut", () => {
		const silent = { ended: false, frames: [] };
		expect(judgeLive(200, "text/event-stream", silent).verdict).toBe(
			"buffered"
		);
		expect(
			judgeLive(200, "text/event-stream", { ...silent, ended: true }).verdict
		).toBe("cut");
	});

	test("ready without a heartbeat is no-heartbeat while open, cut once ended", () => {
		const readyOnly = { ended: false, frames: [{ atMs: 1, text: READY }] };
		expect(judgeLive(200, "text/event-stream", readyOnly).verdict).toBe(
			"no-heartbeat"
		);
		expect(
			judgeLive(200, "text/event-stream", { ...readyOnly, ended: true }).verdict
		).toBe("cut");
	});
});

describe("readLive", () => {
	test("stops at the heartbeat without waiting for the stream to end", async () => {
		const response = new Response(
			streamOf(
				[
					{ delayMs: 0, text: READY },
					{ delayMs: 20, text: HEARTBEAT },
				],
				"open"
			),
			{ headers: STREAM_HEADERS }
		);
		const started = performance.now();
		const read = await readLive(response, started, 2000);
		expect(read.ended).toBe(false);
		expect(liveTimeline(read.frames).heartbeatMs).not.toBeNull();
		expect(performance.now() - started).toBeLessThan(1000);
	});

	test("a reset after ready reads as ended", async () => {
		const response = new Response(
			streamOf([{ delayMs: 0, text: READY }], "error"),
			{ headers: STREAM_HEADERS }
		);
		const read = await readLive(response, performance.now(), 2000);
		expect(read.ended).toBe(true);
		expect(judgeLive(200, "text/event-stream", read).verdict).toBe("cut");
	});

	test("an open stream that stays silent stops at the limit", async () => {
		const response = new Response(
			streamOf([{ delayMs: 0, text: READY }], "open"),
			{ headers: STREAM_HEADERS }
		);
		const read = await readLive(response, performance.now(), 80);
		expect(read.ended).toBe(false);
		expect(judgeLive(200, "text/event-stream", read).verdict).toBe(
			"no-heartbeat"
		);
	});
});

describe("probeLive", () => {
	test("sends the cookie and the stream Accept, judges the answer", async () => {
		let sent: Headers | undefined;
		const fake = ((url: URL, init?: RequestInit) => {
			sent = new Headers(init?.headers);
			expect(url.href).toBe("https://x.test/api/live");
			expect(init?.redirect).toBe("manual");
			return Promise.resolve(
				new Response(
					streamOf(
						[
							{ delayMs: 0, text: READY },
							{ delayMs: 5, text: HEARTBEAT },
						],
						"open"
					),
					{ headers: STREAM_HEADERS }
				)
			);
		}) as unknown as typeof fetch;
		const result = await probeLive("https://x.test", {
			cookie: "s=1",
			fetchImpl: fake,
			limitMs: 2000,
		});
		expect(sent?.get("cookie")).toBe("s=1");
		expect(sent?.get("accept")).toBe("text/event-stream");
		expect(result.verdict).toBe("ok");
		expect(JSON.stringify(result)).not.toContain("s=1");
	});

	test("a 503 while the feed is down is refused, with its status", async () => {
		const result = await probeLive("https://x.test", {
			fetchImpl: fakeFetch(
				new Response('{"error":"LIVE_DOWN"}', {
					headers: { "content-type": "application/json" },
					status: 503,
				})
			),
		});
		expect(result).toMatchObject({ status: 503, verdict: "refused" });
	});

	test("no connection is unreachable and never throws", async () => {
		const failing = (() =>
			Promise.reject(new TypeError("fetch failed"))) as unknown as typeof fetch;
		const result = await probeLive("https://x.test", { fetchImpl: failing });
		expect(result).toMatchObject({
			error: "TypeError",
			verdict: "unreachable",
		});
	});
});
