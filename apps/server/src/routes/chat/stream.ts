// Live chat: the push side of the chat package.
//
//   GET  /stream?channel&live    Server-Sent Events: ready, message, delete,
//                                typing, presence, reset (contracts/chat.ts)
//   POST /typing {channel}       "I am typing" signal
//
// The stream replaces the 3 s poll of GET /messages: the server writes each
// event the moment MongoDB commits it. A browser reconnects by itself and
// sends the last cursor it saw (`Last-Event-ID`), so nothing is lost across a
// blip or a deploy; when the cursor can no longer be replayed the first event
// says `resumed: false` and the client reloads the channel.

import { streamQuerySchema, typingBodySchema } from "@hype/contracts/chat";
import { Hono } from "hono";
import type { SSEStreamingApi } from "hono/streaming";
import { streamSSE } from "hono/streaming";
import { z } from "zod";

import { HttpError } from "../../lib/errors";
import type { AppEnv } from "../../lib/http";
import { rateLimit, requireUser, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { ensureChatFeed } from "../../services/chat/live/feed";
import type { ChatHub, ChatLiveEntry } from "../../services/chat/live/hub";
import { chatHub } from "../../services/chat/live/hub";
import type { ChatStreamViewer } from "../../services/chat/live/web";
import { frameOf, sendTyping } from "../../services/chat/live/web";
import { actorOf, assertNotBanned, ok } from "./context";

const tags = ["chat"];
const okBody = z.object({ ok: z.literal(true) });

/** Open streams one user may hold (tabs, devices). */
export const CHAT_STREAMS_PER_USER = 5;
/** Open streams of this process, all users. */
export const CHAT_STREAMS_MAX = 2000;
/**
 * A comment line this often keeps every hop open: Bun closes idle sockets
 * after 120 s, nginx after 120 s, Next's `/api` rewrite after 30 s and
 * Cloudflare after 100 s.
 */
export const CHAT_STREAM_HEARTBEAT_MS = 15_000;
/**
 * A stream ends after this long and the browser reconnects, so a session that
 * ended (sign-out, ban of the account) stops receiving within this time.
 */
export const CHAT_STREAM_MAX_AGE_MS = 30 * 60_000;
/** Frames a slow client may leave unsent before the stream is dropped. */
export const CHAT_STREAM_MAX_BACKLOG = 500;
/** Delay the browser waits before it reconnects (SSE `retry:`). */
const RECONNECT_MS = 3000;

interface OpenStream {
	close: () => void;
	userId: string;
}

// `bun --hot` re-evaluates modules: open streams are process-wide state.
const registry = globalThis as { __hypeChatStreams?: Set<OpenStream> };
const openStreams = (): Set<OpenStream> => {
	registry.__hypeChatStreams ??= new Set();
	return registry.__hypeChatStreams;
};

/** Open streams of this process (health, tests). */
export const chatStreamCount = (): number => openStreams().size;

/** End every stream (shutdown): browsers reconnect to the next instance. */
export function closeChatStreams(): void {
	for (const stream of [...openStreams()]) {
		stream.close();
	}
}

/** Reserve a stream for `userId`, or answer 429. */
function takeSlot(userId: string): OpenStream {
	const streams = openStreams();
	let mine = 0;
	for (const stream of streams) {
		if (stream.userId === userId) {
			mine += 1;
		}
	}
	if (mine >= CHAT_STREAMS_PER_USER || streams.size >= CHAT_STREAMS_MAX) {
		throw new HttpError(429, "RATE_LIMITED", "Too many open chat streams");
	}
	const slot: OpenStream = { close: () => undefined, userId };
	streams.add(slot);
	return slot;
}

interface StreamInput {
	hub: ChatHub;
	/** Cursor to continue from (`Last-Event-ID`, else the `live` query). */
	resumeFrom: string | undefined;
	slot: OpenStream;
	viewer: ChatStreamViewer;
}

/** Write the viewer's frames until the client leaves or the stream ends. */
async function runStream(
	stream: SSEStreamingApi,
	{ hub, resumeFrom, slot, viewer }: StreamInput
): Promise<void> {
	let finish: () => void = () => undefined;
	const finished = new Promise<void>((resolve) => {
		finish = resolve;
	});
	slot.close = finish;
	stream.onAbort(finish);

	// One write after another, in hub order.
	let chain: Promise<unknown> = Promise.resolve();
	let backlog = 0;
	const enqueue = (write: () => Promise<unknown>) => {
		backlog += 1;
		if (backlog > CHAT_STREAM_MAX_BACKLOG) {
			finish();
			return;
		}
		chain = chain
			.then(write)
			.catch(finish)
			.finally(() => {
				backlog -= 1;
			});
	};
	const deliver = (entry: ChatLiveEntry) =>
		enqueue(async () => {
			const frame = await frameOf(hub, entry, viewer);
			if (frame) {
				await stream.writeSSE({
					data: JSON.stringify(frame.data),
					event: frame.event,
					id: frame.id,
				});
			}
		});

	// No await between reading the replay and subscribing: no event can fall
	// between the two, and none is delivered twice.
	const from = hub.parse(resumeFrom);
	const missed = from === null ? null : hub.since(from);
	const start = hub.cursor(missed === null ? undefined : (from ?? undefined));
	const live = hub.cursor();
	const unsubscribe = hub.subscribe(deliver);
	enqueue(() =>
		stream.writeSSE({
			data: JSON.stringify({ live, resumed: missed !== null }),
			event: "ready",
			id: start,
			retry: RECONNECT_MS,
		})
	);
	for (const entry of missed ?? []) {
		deliver(entry);
	}

	const heartbeat = setInterval(() => {
		// The cursor of NOW: every earlier event is already queued before this
		// line, so a client that reconnects from it has missed nothing.
		const id = hub.cursor();
		enqueue(() => stream.write(`id: ${id}\n: hb\n\n`));
	}, CHAT_STREAM_HEARTBEAT_MS);
	const maxAge = setTimeout(finish, CHAT_STREAM_MAX_AGE_MS);
	try {
		await finished;
	} finally {
		clearInterval(heartbeat);
		clearTimeout(maxAge);
		unsubscribe();
		openStreams().delete(slot);
	}
}

export const streamRoutes = new Hono<AppEnv>()
	.get(
		"/stream",
		describe({
			contentType: "text/event-stream",
			summary: "Live chat stream (Server-Sent Events)",
			tags,
		}),
		requireUser,
		validate("query", streamQuerySchema),
		async (c) => {
			const { channel, live } = c.req.valid("query");
			const actor = actorOf(c);
			const slot = takeSlot(actor.userId);
			try {
				await ensureChatFeed();
			} catch (err) {
				openStreams().delete(slot);
				throw err;
			}
			const input: StreamInput = {
				hub: chatHub(),
				resumeFrom: c.req.header("Last-Event-ID") ?? live,
				slot,
				viewer: { channel, steamId: actor.steamId },
			};
			const response = streamSSE(
				c,
				(stream) => runStream(stream, input),
				() => {
					openStreams().delete(slot);
					return Promise.resolve();
				}
			);
			// Set on the context, not on `response`: Hono applies the context's
			// headers (streamSSE's own `no-cache` among them) again whenever a
			// later middleware touches the response, which would drop these.
			// `no-transform`: no proxy may compress (and so buffer) the stream;
			// Next's `/api` rewrite gzips everything else.
			// `X-Accel-Buffering: no`: nginx passes each event on at once.
			c.header("Cache-Control", "no-cache, no-transform");
			c.header("X-Accel-Buffering", "no");
			return response;
		}
	)
	.post(
		"/typing",
		describe({
			response: okBody,
			summary: "Tell a channel that the viewer is typing",
			tags,
		}),
		requireUser,
		rateLimit({ key: "chat.typing", max: 5, windowMs: 10_000 }),
		validate("json", typingBodySchema),
		async (c) => {
			assertNotBanned(c);
			await sendTyping(actorOf(c), c.req.valid("json").channel);
			return c.json(ok);
		}
	);
