// Live chat: the push side of the chat package.
//
//   GET  /stream?channel&list&live&viewer
//                                Server-Sent Events: ready, message, delete,
//                                typing, presence, members, blocks, reset
//                                (contracts/chat.ts)
//   POST /typing {channel}       "I am typing" signal
//
// The stream replaces the 3 s poll of GET /messages: the server writes each
// event the moment MongoDB commits it. A browser reconnects by itself and
// sends the last cursor it saw (`Last-Event-ID`), so nothing is lost across a
// blip or a deploy; when the cursor can no longer be replayed the first event
// says `resumed: false` and the client reloads the channel.

import {
	type ChatStreamEventName,
	streamQuerySchema,
	typingBodySchema,
} from "@hype/contracts/chat";
import { Hono } from "hono";
import { type SSEStreamingApi, streamSSE } from "hono/streaming";
import { z } from "zod";

import { HttpError } from "../../lib/errors";
import { type AppEnv, rateLimit, requireUser, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { sseRetryMs } from "../../lib/sse-retry";
import { hiddenAuthorsOf } from "../../services/chat/blocked";
import { ensureChatFeed } from "../../services/chat/live/feed";
import {
	type ChatHub,
	type ChatLiveEntry,
	chatHub,
} from "../../services/chat/live/hub";
import {
	blocksOf,
	type ChatStreamViewer,
	followBlocks,
	frameOf,
	sendTyping,
} from "../../services/chat/live/web";
import { memberView, sharedChannelMembers } from "../../services/chat/members";
import { isGlobal } from "../../services/chat/messages";
import {
	keepViewing,
	sharedViewers,
	withoutHidden,
} from "../../services/chat/web-viewers";
import { actorOf, assertNotBanned, ok } from "./context";

const tags = ["chat"];
const okBody = z.object({ ok: z.literal(true) });

/**
 * Open streams one user may hold (tabs, devices): many keep a dozen tabs open,
 * and a chat tab has two streams, the channel's and the channel list's.
 */
export const CHAT_STREAMS_PER_USER = 40;
/** Open streams of this process, all users. */
export const CHAT_STREAMS_MAX = 2000;
/**
 * A `ping` event this often keeps every hop open: Bun closes idle sockets
 * after 120 s, nginx after 120 s, Next's `/api` rewrite after 30 s and
 * Cloudflare after 100 s. It is an event, not a comment line, because a
 * browser's EventSource never shows comments: the website counts pings to
 * notice a connection that died without closing (a laptop waking from sleep,
 * a phone switching networks) and reconnects.
 */
export const CHAT_STREAM_HEARTBEAT_MS = 15_000;
/**
 * A stream ends after this long and the browser reconnects, so a session that
 * ended (sign-out, ban of the account) stops receiving within this time.
 */
export const CHAT_STREAM_MAX_AGE_MS = 30 * 60_000;
/** How often a stream checks who is in its channel (sent when it changed). */
export const CHAT_MEMBERS_REFRESH_MS = 10_000;
/** Frames a slow client may leave unsent before the stream is dropped. */
export const CHAT_STREAM_MAX_BACKLOG = 500;

/** What the channel list's stream passes on of its channel's events. */
const LIST_EVENTS: ReadonlySet<ChatStreamEventName> = new Set([
	"delete",
	"message",
	"reset",
]);

interface OpenStream {
	close: () => void;
	/** Closed while it was still opening: it ends as soon as it runs. */
	ended: boolean;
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

/**
 * End every stream (shutdown, `stopBackground` in index.ts): a stream is a
 * request that never ends by itself, so an open one held each release until
 * the deadline. Browsers reconnect to the next instance.
 */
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
	const slot: OpenStream = {
		close: () => {
			slot.ended = true;
		},
		ended: false,
		userId,
	};
	streams.add(slot);
	return slot;
}

interface StreamInput {
	hub: ChatHub;
	/** The channel list's message lines (#2036): nothing else is sent. */
	list: boolean;
	/** Cursor to continue from (`Last-Event-ID`, else the `live` query). */
	resumeFrom: string | undefined;
	slot: OpenStream;
	viewer: ChatStreamViewer;
	/** The website: its user is one of the channel's viewers (#842). */
	watching: boolean;
}

/**
 * Who is in the channel (`members` event): once when the stream opens (it may
 * have changed since the channel was opened), then every
 * CHAT_MEMBERS_REFRESH_MS when it differs from what the client shows
 * (`view`). Web visitors come and go without a join/leave line, and a player
 * who crashes has no leave line, so this list is what keeps the count true.
 * In a server channel it also says who has the chat open on the website.
 * The event carries no `id:`: a snapshot is not a place to resume the stream
 * from.
 */
function sendMembers(
	stream: SSEStreamingApi,
	viewer: ChatStreamViewer,
	view: ReturnType<typeof memberView>,
	enqueue: (write: () => Promise<unknown>) => void
): { stop: () => void } {
	let stopped = false;
	const send = () => {
		const readAt = Date.now();
		Promise.all([
			sharedChannelMembers(viewer.channel),
			sharedViewers(viewer.channel),
		])
			.then(([players, everyone]) => {
				if (stopped) {
					return;
				}
				// Compared in its turn, after every line queued before it.
				enqueue(async () => {
					const viewers = withoutHidden(everyone, viewer.hidden);
					if (view.due(players, readAt, viewers)) {
						await stream.writeSSE({
							data: JSON.stringify({ players, viewers }),
							event: "members",
						});
					}
				});
			})
			.catch(() => undefined);
	};
	send();
	const timer = setInterval(send, CHAT_MEMBERS_REFRESH_MS);
	return {
		stop: () => {
			stopped = true;
			clearInterval(timer);
		},
	};
}

/** Write the viewer's frames until the client leaves or the stream ends. */
async function runStream(
	stream: SSEStreamingApi,
	{ hub, list, resumeFrom, slot, viewer, watching }: StreamInput
): Promise<void> {
	let finish: () => void = () => undefined;
	const finished = new Promise<void>((resolve) => {
		finish = resolve;
	});
	slot.close = finish;
	if (slot.ended) {
		finish();
	}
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
	const view = memberView(isGlobal(viewer.channel));
	// No `id:`: like `members`, it is not a place to resume from.
	const sendBlocks = () =>
		stream.writeSSE({
			data: JSON.stringify(blocksOf(viewer)),
			event: "blocks",
		});
	const deliver = (entry: ChatLiveEntry) =>
		enqueue(async () => {
			const blocksRead = await followBlocks(entry, viewer);
			const frame = await frameOf(hub, entry, viewer);
			if (frame && (!list || LIST_EVENTS.has(frame.event))) {
				await stream.writeSSE({
					data: JSON.stringify(frame.data),
					event: frame.event,
					id: frame.id,
				});
				if (frame.event === "presence") {
					const { author, count, kind } = frame.data.item;
					// A hop or a line of several players changes no client's list:
					// the next `members` read does. A web viewer's line (#842) is
					// passed on although it is about no player: a client from before
					// it lists them as one, and the list sent again takes them out.
					if (kind !== "hop" && count === undefined) {
						view.line(kind, author.steamId, Date.now());
					}
				}
			}
			if (blocksRead) {
				await sendBlocks();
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
			retry: sseRetryMs(),
		})
	);
	if (missed === null) {
		// A block made in the gap cannot be replayed either.
		enqueue(sendBlocks);
	}
	for (const entry of missed ?? []) {
		deliver(entry);
	}

	const heartbeat = setInterval(() => {
		// The cursor of NOW: every earlier event is already queued before this
		// line, so a client that reconnects from it has missed nothing.
		const id = hub.cursor();
		enqueue(() => stream.writeSSE({ data: "{}", event: "ping", id }));
	}, CHAT_STREAM_HEARTBEAT_MS);
	const members = list ? null : sendMembers(stream, viewer, view, enqueue);
	const viewing = watching
		? keepViewing({
				channel: viewer.channel,
				steamId: viewer.steamId,
				userId: slot.userId,
			})
		: null;
	const maxAge = setTimeout(finish, CHAT_STREAM_MAX_AGE_MS);
	try {
		await finished;
	} finally {
		members?.stop();
		viewing?.stop();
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
			const { channel, list, live, viewer } = c.req.valid("query");
			const actor = actorOf(c);
			const slot = takeSlot(actor.userId);
			let hidden: ReadonlySet<string>;
			try {
				[hidden] = await Promise.all([
					hiddenAuthorsOf(actor),
					ensureChatFeed(),
				]);
			} catch (err) {
				openStreams().delete(slot);
				throw err;
			}
			const input: StreamInput = {
				hub: chatHub(),
				list: list === "1",
				resumeFrom: c.req.header("Last-Event-ID") ?? live,
				slot,
				viewer: {
					channel,
					hidden,
					steamId: actor.steamId,
					userId: actor.userId,
				},
				watching: viewer === "1",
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
