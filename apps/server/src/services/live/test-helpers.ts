// Helpers of the live tests: a sink that records frames, and reading the
// frames back with the SSE parser the native and desktop clients use.
import type { SseEvent } from "@hype/contracts/live-sse";
import { createSseParser } from "@hype/contracts/live-sse";

import type { LiveViewer } from "./audience";
import type {
	LiveConnection,
	LiveConnectionOptions,
	LiveSink,
} from "./connection";
import { openLiveConnection } from "./connection";
import type { LiveHub } from "./hub";

export interface RecordedFrame {
	data: unknown;
	event: string;
	/** Last event id after this frame. */
	id: string;
}

export interface RecordingSink extends LiveSink {
	/** Events written so far (comment lines are not events). */
	frames: () => RecordedFrame[];
	/** When each event frame was written (ms), in order. */
	frameTimes: () => number[];
	/** Last event id the client would resume from. */
	lastEventId: () => string;
	/** Everything written, as text. */
	text: () => string;
	/** Calls of `write`. */
	writes: () => number;
}

const toFrame = (event: SseEvent): RecordedFrame => ({
	data: JSON.parse(event.data) as unknown,
	event: event.event,
	id: event.id,
});

/** A sink that takes every write at once. */
export function recordingSink(): RecordingSink {
	const parser = createSseParser();
	const frames: RecordedFrame[] = [];
	const frameTimes: number[] = [];
	let text = "";
	let writes = 0;
	return {
		frames: () => frames,
		frameTimes: () => frameTimes,
		lastEventId: () => parser.lastEventId,
		text: () => text,
		write: (chunk) => {
			writes += 1;
			text += chunk;
			for (const event of parser.feed(chunk)) {
				frames.push(toFrame(event));
				frameTimes.push(Date.now());
			}
			return Promise.resolve();
		},
		writes: () => writes,
	};
}

/** Frames of one event name. */
export const framesOf = (sink: RecordingSink, event: string): RecordedFrame[] =>
	sink.frames().filter((frame) => frame.event === event);

/** Every hint written so far, in order. */
export const hintsOf = (
	sink: RecordingSink
): { id?: string; topic: string }[] =>
	framesOf(sink, "hints").flatMap(
		(frame) => (frame.data as { hints: { id?: string; topic: string }[] }).hints
	);

export const sleep = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Wait until `check` is true (polls every 5 ms), or throw after `ms`. */
export async function until(
	check: () => boolean,
	ms = 5000,
	what = "condition"
): Promise<void> {
	const end = Date.now() + ms;
	while (!check()) {
		if (Date.now() > end) {
			throw new Error(`${what} not met within ${ms} ms`);
		}
		// biome-ignore lint/performance/noAwaitInLoops: polling
		await sleep(5);
	}
}

/** 24-hex id from a number (stable test ids). */
export const oid = (n: number): string => n.toString(16).padStart(24, "0");

const opened: LiveConnection[] = [];

/** Have `closeLiveConnections` end a connection a test opened itself. */
export function trackLiveConnection(
	connection: LiveConnection
): LiveConnection {
	opened.push(connection);
	return connection;
}

/** A connection with short timers; `gap` is every topic's pacing gap. */
export function connectLive(
	hub: LiveHub,
	viewer: LiveViewer,
	extra: Partial<LiveConnectionOptions> & { gap?: number } = {}
): { connection: LiveConnection; sink: RecordingSink } {
	const sink = recordingSink();
	const { gap = 10, ...options } = extra;
	const connection = openLiveConnection({
		coalesceMs: 10,
		gapOf: () => gap,
		heartbeatMs: 60_000,
		hub,
		sink,
		viewer,
		...options,
	});
	trackLiveConnection(connection);
	return { connection, sink };
}

/** End every connection `connectLive` opened (afterEach). */
export function closeLiveConnections(): void {
	for (const connection of opened.splice(0)) {
		connection.close("shutdown");
	}
}
