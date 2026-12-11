/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { LiveTransportEnd } from "@hype/contracts/live-connection";
import {
	createLiveConnection,
	liveRetryDelay,
} from "@hype/contracts/live-connection";
import { createFakeTimers } from "@hype/contracts/live-fake-timers";
import type { XhrLike } from "./live-xhr";
import { createXhrTransport, LIVE_XHR_MAX_TEXT } from "./live-xhr";

/** A scripted XMLHttpRequest: the test plays the server. */
class FakeXhr implements XhrLike {
	aborted = false;
	method = "";
	onerror: XhrLike["onerror"] = null;
	onreadystatechange: XhrLike["onreadystatechange"] = null;
	readyState = 0;
	requestHeaders: Record<string, string> = {};
	responseHeaders: Record<string, string> = {};
	responseText = "";
	sent = false;
	status = 0;
	timeout = -1;
	url = "";
	withCredentials = false;

	abort() {
		this.aborted = true;
	}
	getResponseHeader(name: string) {
		return this.responseHeaders[name.toLowerCase()] ?? null;
	}
	open(method: string, url: string) {
		this.method = method;
		this.url = url;
	}
	send() {
		this.sent = true;
	}
	setRequestHeader(name: string, value: string) {
		this.requestHeaders[name] = value;
	}

	private fire() {
		(this.onreadystatechange as (() => void) | null)?.();
	}
	/** Response headers arrive. */
	respond(
		status: number,
		contentType: string,
		extra: Record<string, string> = {}
	) {
		this.status = status;
		this.responseHeaders = { "content-type": contentType, ...extra };
		this.readyState = 2;
		this.fire();
	}
	/** More body arrives (React Native fires LOADING per chunk). */
	chunk(text: string) {
		this.responseText += text;
		this.readyState = 3;
		this.fire();
	}
	/** The response ends. */
	finish() {
		this.readyState = 4;
		this.fire();
	}
	fail() {
		this.status = 0;
		(this.onerror as (() => void) | null)?.();
	}
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup(headers: Record<string, string> = {}) {
	const xhrs: FakeXhr[] = [];
	const transport = createXhrTransport({
		createXhr: () => {
			const xhr = new FakeXhr();
			xhrs.push(xhr);
			return xhr;
		},
		headers: () => Promise.resolve(headers),
		url: "https://api.example/api/live",
		withCredentials: false,
	});
	const texts: string[] = [];
	const ends: LiveTransportEnd[] = [];
	let opens = 0;
	const handlers = {
		onEnd: (end: LiveTransportEnd) => ends.push(end),
		onOpen: () => {
			opens += 1;
		},
		onText: (text: string) => texts.push(text),
	};
	return { ends, handlers, opens: () => opens, texts, transport, xhrs };
}

describe("XMLHttpRequest live transport", () => {
	test("sends the stream headers, the cursor and the session headers", async () => {
		const t = setup({ cookie: "s=1", "x-hype-client": "native/1.0.0" });
		t.transport.open("42", t.handlers);
		await tick();
		const [xhr] = t.xhrs;
		expect(xhr?.method).toBe("GET");
		expect(xhr?.url).toBe("https://api.example/api/live");
		expect(xhr?.requestHeaders).toEqual({
			Accept: "text/event-stream",
			"Cache-Control": "no-cache",
			"Last-Event-ID": "42",
			cookie: "s=1",
			"x-hype-client": "native/1.0.0",
		});
		expect(xhr?.timeout).toBe(0);
		expect(xhr?.onreadystatechange).not.toBeNull();
		expect(xhr?.sent).toBe(true);
	});

	test("no Last-Event-ID without a cursor", async () => {
		const t = setup();
		t.transport.open(null, t.handlers);
		await tick();
		expect(t.xhrs[0]?.requestHeaders["Last-Event-ID"]).toBeUndefined();
	});

	test("hands over only the new part of the growing responseText", async () => {
		const t = setup();
		t.transport.open(null, t.handlers);
		await tick();
		const xhr = t.xhrs[0] as FakeXhr;
		xhr.respond(200, "text/event-stream; charset=utf-8");
		xhr.chunk("event: rea");
		xhr.chunk('dy\ndata: {"resumed":true}\n\n');
		expect(t.opens()).toBe(1);
		expect(t.texts).toEqual(["event: rea", 'dy\ndata: {"resumed":true}\n\n']);
	});

	test("an error status ends at the headers with its Retry-After", async () => {
		const t = setup();
		t.transport.open(null, t.handlers);
		await tick();
		const xhr = t.xhrs[0] as FakeXhr;
		xhr.respond(429, "application/json", { "retry-after": "30" });
		expect(t.ends).toEqual([{ retryAfter: "30", status: 429 }]);
		expect(xhr.aborted).toBe(true);
		expect(t.opens()).toBe(0);
	});

	test("a 200 that is not an event stream (captive portal) is a failure", async () => {
		const t = setup();
		t.transport.open(null, t.handlers);
		await tick();
		(t.xhrs[0] as FakeXhr).respond(200, "text/html");
		expect(t.ends).toEqual([{ retryAfter: null, status: 200 }]);
	});

	test("network errors and the end of the body end the connection once", async () => {
		const t = setup();
		t.transport.open(null, t.handlers);
		await tick();
		const xhr = t.xhrs[0] as FakeXhr;
		xhr.respond(200, "text/event-stream");
		xhr.fail();
		xhr.finish();
		expect(t.ends).toEqual([{ retryAfter: null, status: 0 }]);
	});

	test("a long connection is recycled before responseText grows too big", async () => {
		const t = setup();
		t.transport.open(null, t.handlers);
		await tick();
		const xhr = t.xhrs[0] as FakeXhr;
		xhr.respond(200, "text/event-stream");
		xhr.chunk(":".repeat(LIVE_XHR_MAX_TEXT));
		expect(t.ends).toHaveLength(0);
		xhr.chunk(":\n\n");
		expect(t.ends).toEqual([{ retryAfter: null, status: 200 }]);
		expect(xhr.aborted).toBe(true);
	});

	test("close before the headers resolve never opens a request", async () => {
		const t = setup();
		const close = t.transport.open(null, t.handlers);
		close();
		await tick();
		expect(t.xhrs).toHaveLength(0);
	});

	test("close aborts quietly", async () => {
		const t = setup();
		const close = t.transport.open(null, t.handlers);
		await tick();
		close();
		const xhr = t.xhrs[0] as FakeXhr;
		expect(xhr.aborted).toBe(true);
		expect(xhr.onreadystatechange).toBeNull();
		expect(t.ends).toHaveLength(0);
	});

	test("failing header lookup ends the connection", async () => {
		const ends: LiveTransportEnd[] = [];
		const transport = createXhrTransport({
			createXhr: () => new FakeXhr(),
			headers: () => Promise.reject(new Error("keychain locked")),
			url: "https://api.example/api/live",
			withCredentials: true,
		});
		transport.open(null, {
			onEnd: (end) => ends.push(end),
			onOpen: () => undefined,
			onText: () => undefined,
		});
		await tick();
		expect(ends).toEqual([{ retryAfter: null, status: 0 }]);
	});
});

describe("live connection over XMLHttpRequest", () => {
	test("resumes from the last event id after a drop", async () => {
		const t = setup();
		const timers = createFakeTimers();
		const hints: string[] = [];
		const connection = createLiveConnection({
			onHints: (list) => hints.push(...list.map((h) => h.topic)),
			onResync: () => hints.push("resync"),
			random: () => 0.5,
			timers,
			transport: t.transport,
		});
		connection.start();
		await tick();
		const first = t.xhrs[0] as FakeXhr;
		first.respond(200, "text/event-stream");
		first.chunk(
			'id: 1\nevent: ready\ndata: {"live":"1","resumed":false,"scopes":["public"]}\n\n'
		);
		first.chunk(
			'id: 2\nevent: hints\ndata: {"hints":[{"topic":"servers"}]}\n\n'
		);
		expect(connection.getStatus()).toBe("open");
		first.finish();
		expect(connection.getStatus()).toBe("connecting");
		timers.advance(liveRetryDelay(1, 1000, 0.5));
		await tick();
		const second = t.xhrs[1] as FakeXhr;
		expect(second.requestHeaders["Last-Event-ID"]).toBe("2");
		second.respond(200, "text/event-stream");
		second.chunk(
			'id: 3\nevent: ready\ndata: {"live":"1","resumed":true,"scopes":["public"]}\n\n'
		);
		expect(connection.getStatus()).toBe("open");
		expect(hints).toEqual(["resync", "servers"]);
		connection.stop();
		expect(second.aborted).toBe(true);
	});
});
