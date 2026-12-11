import { describe, expect, test } from "bun:test";

import { createSseParser } from "./live-sse";

/** Feed `pieces` in order and collect every event. */
const feedAll = (pieces: string[], lastEventId?: string) => {
	const parser = createSseParser(lastEventId);
	const events = pieces.flatMap((piece) => parser.feed(piece));
	return { events, parser };
};

describe("SSE parser", () => {
	test("parses named events with ids and JSON data", () => {
		const { events, parser } = feedAll([
			'id: 7\nevent: hints\ndata: {"hints":[{"topic":"servers"}]}\n\n',
		]);
		expect(events).toEqual([
			{ data: '{"hints":[{"topic":"servers"}]}', event: "hints", id: "7" },
		]);
		expect(parser.lastEventId).toBe("7");
	});

	test("events split anywhere across chunks come out whole", () => {
		const stream =
			'event: ready\ndata: {"live":"a","resumed":true}\nid: 1\n\nevent: reset\ndata: {}\nid: 2\n\n';
		const whole = feedAll([stream]).events;
		for (let cut = 1; cut < stream.length; cut += 1) {
			const split = feedAll([stream.slice(0, cut), stream.slice(cut)]);
			expect(split.events).toEqual(whole);
		}
		const byChar = feedAll([...stream]);
		expect(byChar.events).toEqual(whole);
		expect(byChar.parser.lastEventId).toBe("2");
	});

	test("CRLF, CR and LF line ends, also a CRLF split between chunks", () => {
		const crlf = feedAll(["data: a\r\n\r\n"]).events;
		const cr = feedAll(["data: a\r\r"]).events;
		const split = feedAll(["data: a\r", "\n\r", "\n"]).events;
		const expected = [{ data: "a", event: "message", id: "" }];
		expect(crlf).toEqual(expected);
		expect(cr).toEqual(expected);
		expect(split).toEqual(expected);
	});

	test("comments are heartbeats, not events", () => {
		const { events } = feedAll([": keep-alive\n\n", ":\n\n"]);
		expect(events).toEqual([]);
	});

	test("multi-line data joins with newlines; field without colon", () => {
		const { events } = feedAll(["data: one\ndata\ndata:two\n\n"]);
		expect(events).toEqual([{ data: "one\n\ntwo", event: "message", id: "" }]);
	});

	test("a byte order mark at the very start is dropped", () => {
		const { events } = feedAll(["﻿data: x\n\n"]);
		expect(events).toEqual([{ data: "x", event: "message", id: "" }]);
	});

	test("the cursor moves when an event is dispatched, not before", () => {
		const parser = createSseParser("4");
		expect(parser.lastEventId).toBe("4");
		parser.feed("id: 5\ndata: x\n");
		// The connection may drop here: 5 was never delivered, resume from 4.
		expect(parser.lastEventId).toBe("4");
		parser.feed("\n");
		expect(parser.lastEventId).toBe("5");
	});

	test("an id-only block moves the cursor without an event; NUL ids are ignored", () => {
		const parser = createSseParser();
		expect(parser.feed("id: 9\n\n")).toEqual([]);
		expect(parser.lastEventId).toBe("9");
		parser.feed("id: bad\0id\ndata: y\n\n");
		expect(parser.lastEventId).toBe("9");
	});

	test("the cursor carries over to the next connection's parser", () => {
		const { events } = feedAll(["data: z\n\n"], "12");
		expect(events).toEqual([{ data: "z", event: "message", id: "12" }]);
	});

	test("retry takes digits only", () => {
		const parser = createSseParser();
		parser.feed("retry: 2500\n\n");
		expect(parser.retryMs).toBe(2500);
		parser.feed("retry: soon\n\n");
		expect(parser.retryMs).toBe(2500);
	});

	test("an unfinished event is not dispatched", () => {
		const { events } = feedAll(["event: hints\ndata: {}"]);
		expect(events).toEqual([]);
	});
});
