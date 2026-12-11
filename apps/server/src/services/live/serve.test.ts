// The body of `GET /api/live` over a real socket (Bun's server, Hono's
// stream, the connection): a client that stops reading is found by the
// socket's own back-pressure, and a stream the server ends is ended for the
// client too. No database.
import { afterEach, describe, expect, test } from "bun:test";
import type { Socket } from "node:net";
import { connect } from "node:net";
import { LIVE_PUBLIC_TOPICS } from "@hype/contracts/live";
import { serve as bunServe } from "bun";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";

import { ANONYMOUS_VIEWER } from "./audience";
import type { LiveCloseReason } from "./connection";
import { LIVE_MAX_IDS_PER_TOPIC } from "./connection";
import { LiveHub } from "./hub";
import { serveLiveStream } from "./serve";
import type { OpenLiveStream } from "./streams";
import {
	liveStreamCount,
	openLiveStreams,
	releaseLiveStream,
	takeLiveStream,
} from "./streams";
import { oid, sleep, until } from "./test-helpers";

interface Served {
	/** True once Hono's stream was closed after the handler. */
	bodyClosed: () => boolean;
	hub: LiveHub;
	port: number;
	/** Why the stream ended, or null while it is open. */
	reason: () => LiveCloseReason | null;
	slot: () => OpenLiveStream | undefined;
	stop: () => Promise<void>;
}

const servers: Served[] = [];
const sockets: Socket[] = [];

/** A server whose only route serves one live stream with short timers. */
function serve(stallMs: number): Served {
	const hub = new LiveHub();
	let reason: LiveCloseReason | null = null;
	let bodyClosed = false;
	let slot: OpenLiveStream | undefined;
	const app = new Hono().get("/", (c) => {
		const taken = takeLiveStream({
			ip: "198.51.100.200",
			presence: false,
			sessionId: null,
			viewer: ANONYMOUS_VIEWER,
		});
		slot = taken;
		return streamSSE(c, async (stream) => {
			reason = await serveLiveStream(stream, taken, {
				coalesceMs: 0,
				gapOf: () => 0,
				heartbeatMs: 60_000,
				hub,
				stallMs,
			});
			// What Hono does next. It must not wait on the socket.
			await stream.close();
			bodyClosed = true;
		});
	});
	const server = bunServe({
		fetch: app.fetch,
		hostname: "127.0.0.1",
		port: 0,
	});
	const served: Served = {
		bodyClosed: () => bodyClosed,
		hub,
		port: server.port ?? 0,
		reason: () => reason,
		slot: () => slot,
		stop: () => server.stop(true),
	};
	servers.push(served);
	return served;
}

afterEach(async () => {
	for (const socket of sockets.splice(0)) {
		socket.destroy();
	}
	await Promise.all(servers.splice(0).map((served) => served.stop()));
	for (const stream of [...openLiveStreams()]) {
		releaseLiveStream(stream);
	}
});

/** One frame's worth of changes: every public topic, as many ids as a hint keeps. */
function publishFullFrame(hub: LiveHub, round: number): void {
	for (const topic of LIVE_PUBLIC_TOPICS) {
		for (let i = 0; i < LIVE_MAX_IDS_PER_TOPIC; i += 1) {
			hub.hint({ id: `${oid(round)}-${oid(i)}`, topic });
		}
	}
}

describe("a client that never reads", () => {
	test("the write waits on the full socket, the stream ends as stalled and nothing of it is left", async () => {
		const served = serve(400);
		const socket = connect(served.port, "127.0.0.1", () => {
			socket.write("GET / HTTP/1.1\r\nHost: live.test\r\n\r\n");
		});
		sockets.push(socket);
		// Connected, and from here on not read.
		socket.pause();
		socket.on("error", () => undefined);
		await until(() => served.hub.listenerCount() === 1, 5000);
		expect(liveStreamCount()).toBe(1);

		// Frames of about 16 kB until one is not taken any more: the socket
		// buffers of both ends are full, and the write behind them waits.
		let rounds = 0;
		while (served.reason() === null && rounds < 20_000) {
			publishFullFrame(served.hub, rounds);
			rounds += 1;
			// biome-ignore lint/performance/noAwaitInLoops: one frame after another
			await sleep(1);
		}
		expect(served.reason()).toBe("stalled");
		expect(rounds).toBeLessThan(20_000);
		// The slot, the hub listener and the response body are gone at once,
		// without waiting for the socket.
		expect(liveStreamCount()).toBe(0);
		expect(served.hub.listenerCount()).toBe(0);
		await until(() => served.bodyClosed(), 2000);
	}, 60_000);
});

describe("a client that reads", () => {
	test("gets `ready` at once, hints as they come, and the end when the server ends the stream", async () => {
		const served = serve(5000);
		const res = await fetch(`http://127.0.0.1:${served.port}/`);
		expect(res.headers.get("content-type")).toContain("text/event-stream");
		const reader = (res.body as ReadableStream<Uint8Array>).getReader();
		const decoder = new TextDecoder();
		let text = "";
		let ended = false;
		const pump = (async () => {
			for (;;) {
				// biome-ignore lint/performance/noAwaitInLoops: reading a stream in order
				const { done, value } = await reader.read();
				if (done) {
					break;
				}
				text += decoder.decode(value, { stream: true });
			}
			ended = true;
		})();
		await until(() => text.includes("event: ready\n"), 5000);
		served.hub.hint({ id: "7", topic: "coinflips" });
		await until(() => text.includes('"topic":"coinflips"'), 5000);
		expect(ended).toBe(false);

		served.slot()?.close("session");
		await pump;
		expect(served.reason()).toBe("session");
		expect(liveStreamCount()).toBe(0);
		expect(served.hub.listenerCount()).toBe(0);
		await until(() => served.bodyClosed(), 2000);
	}, 30_000);
});
