// Live updates: the one stream every client holds instead of polling.
//
//   GET /api/live?live=<cursor>&presence=1   Server-Sent Events: ready,
//                                            hints, reset
//                                            (packages/contracts/src/live.ts)
//
// A frame is a hint (a topic, sometimes the id of one record), never data:
// the client refetches through the normal GET routes. Signed out, a stream
// receives public hints only. Signed in, it also receives the hints of its
// own user, and admin hints when the user is an admin. The viewer comes
// from the session cookie of this request and nothing else; the stream sets
// no cookie and is ended when that session ends (services/live).
//
// A client continues after a drop with the last SSE id it saw, as the
// `Last-Event-ID` header (the browser's own reconnect, native, desktop) or
// else as the `live` query (a new EventSource cannot set headers). A cursor
// that cannot be replayed is not an error. `ready` then says
// `resumed: false` and the client refetches.
//
// A page's first stream has no cursor. `age` then says how long ago the page
// began to load (ms), and the stream continues from there, so the page does
// not read everything a second time (#2535).
//
// `presence=1` is the website's: its stream marks the user present on the
// web, in place of the heartbeat the site sent before (services/live/presence.ts).
//
// `launcher=1` is the launcher's: it shows notifications itself while the
// stream is open, so browsers on the same network stay quiet
// (services/live/launcher-presence.ts).
import { hasRole } from "@hype/auth";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { streamSSE } from "hono/streaming";
import { z } from "zod";

import { ENV } from "../env.server";
import {
	type AppContext,
	type AppEnv,
	getClientIp,
	HttpError,
	MOTD_SCOPE,
	rateLimit,
	validate,
} from "../lib/http";
import { describe } from "../lib/route-meta";
import { ANONYMOUS_VIEWER, type LiveViewer } from "../services/live/audience";
import { LIVE_STREAM_MAX_AGE_MS } from "../services/live/connection";
import { liveHub } from "../services/live/hub";
import { liveFeedState } from "../services/live/runtime";
import { serveLiveStream } from "../services/live/serve";
import {
	LIVE_RETRY_AFTER_SECONDS,
	type LiveStreamOwner,
	takeLiveStream,
} from "../services/live/streams";

/** `Retry-After` while the hint feed is not delivering (seconds). */
export const LIVE_FEED_RETRY_AFTER_SECONDS = 5;
/** Connects one user (or address) may make per minute. */
export const LIVE_CONNECTS_PER_MINUTE = 60;
/**
 * Longest `?live=` that is read at all. A cursor of this server is shorter
 * (services/live/cursor.ts); any other string is simply not resumed.
 */
export const LIVE_CURSOR_QUERY_MAX = 64;
/** Oldest page (ms) that `?age=` may name; an older one reads again. */
export const LIVE_PAGE_AGE_MAX_MS = 60_000;
/**
 * No cache may keep the stream, and no proxy may compress (and so buffer)
 * it: Next's `/api` rewrite gzips everything else.
 */
export const LIVE_CACHE_CONTROL = "no-store, no-transform";

const liveQuerySchema = z.object({
	/** How long ago the client's page began to load (ms), without a cursor. */
	age: z.coerce.number().int().min(0).max(LIVE_PAGE_AGE_MAX_MS).optional(),
	/** With `1` the client is a launcher that shows notifications itself. */
	launcher: z.enum(["1"]).optional(),
	/** Cursor to continue from (the last SSE id the client saw). */
	live: z.string().max(LIVE_CURSOR_QUERY_MAX).optional(),
	/** With `1` the stream also marks its user present on the web. */
	presence: z.enum(["1"]).optional(),
});

interface StreamIdentity {
	/** When the session ends (ms), or null for a signed-out stream. */
	expiresAt: number | null;
	owner: LiveStreamOwner;
}

/**
 * Who the stream is, from the session this request carried. `presence` is
 * what the client asked for, like `launcher`. It only ever concerns the caller's own user,
 * who may also post the web heartbeat directly.
 */
function identityOf(
	c: AppContext,
	presence: boolean,
	launcher: boolean
): StreamIdentity {
	const user = c.get("user");
	const session = c.get("session");
	const ip = getClientIp(c);
	if (!(user && session)) {
		return {
			expiresAt: null,
			owner: { ip, presence: false, sessionId: null, viewer: ANONYMOUS_VIEWER },
		};
	}
	const scoped = (session as { scope?: string | null }).scope === MOTD_SCOPE;
	// An in-game (scoped) session gets the player's own hints like the pages it
	// shows (#1561), never the staff ones, and is not "on the web".
	const viewer: LiveViewer = {
		admin: !scoped && hasRole(user.role, "admin"),
		userId: user.id,
	};
	return {
		expiresAt: new Date(session.expiresAt).getTime(),
		owner: {
			ip,
			launcher: launcher && !scoped,
			presence: presence && !scoped,
			sessionId: session.id,
			viewer,
		},
	};
}

/**
 * How long this stream may stay open: between four fifths of the maximum
 * age and all of it, so streams opened together (a deploy) do not return
 * together, and never past the end of the session.
 */
export function liveStreamLifetime(
	expiresAt: number | null,
	now = Date.now(),
	random = Math.random()
): number {
	const spread = LIVE_STREAM_MAX_AGE_MS * (0.8 + 0.2 * random);
	return Math.max(
		0,
		expiresAt === null ? spread : Math.min(spread, expiresAt - now)
	);
}

/**
 * With the stream switched off the route does not exist. That comes before
 * every other answer (rate limit, validation), so clients always read 404
 * as "this server has no stream" and poll.
 */
const liveSwitch = createMiddleware<AppEnv>(async (_c, next) => {
	if (ENV.LIVE_STREAM === false) {
		throw new HttpError(404, "FEATURE_OFF", "Not found");
	}
	await next();
});

/**
 * The stream's own headers. They are set on the context, not on the
 * response, because Hono applies the context's headers again whenever a
 * later middleware touches the response (streamSSE's own `no-cache` among
 * them), which would drop headers set on the response.
 */
function streamHeaders(c: AppContext): void {
	c.header("Cache-Control", LIVE_CACHE_CONTROL);
	// nginx passes each event on at once.
	c.header("X-Accel-Buffering", "no");
}

export const liveRoutes = new Hono<AppEnv>().get(
	"/",
	describe({
		contentType: "text/event-stream",
		description:
			"One stream per client. Events are `ready` (first; `scopes` lists what this stream receives), `hints` (topics that changed, sometimes with the id of one record, to refetch) and `reset` (refetch everything live). Frames carry no data. Resume with `Last-Event-ID` or `?live=`; the cursor is an opaque string. A first stream without a cursor may send `?age=`, how many milliseconds ago its page began to load, and hears what changed since then. `?presence=1` (the website) also marks the user present on the web while the stream is open. `?launcher=1` (the launcher) says that this client shows notifications itself: browsers on the same network stay quiet meanwhile.",
		errors: [
			{
				code: "RATE_LIMITED",
				description:
					"Too many open streams for this session, account or address, or too many connects",
				status: 429,
			},
			{
				code: "LIVE_UNAVAILABLE",
				description: "The hint feed is not running. Poll, and try again later",
				status: 503,
			},
		],
		summary: "Live update hints (Server-Sent Events)",
		tags: ["live"],
	}),
	liveSwitch,
	rateLimit({
		key: "live.connect",
		max: LIVE_CONNECTS_PER_MINUTE,
		store: "memory",
		windowMs: 60_000,
	}),
	validate("query", liveQuerySchema),
	(c) => {
		if (liveFeedState() !== "live") {
			c.header("Retry-After", String(LIVE_FEED_RETRY_AFTER_SECONDS));
			throw new HttpError(
				503,
				"LIVE_UNAVAILABLE",
				"Live updates are not available right now"
			);
		}
		if (c.req.method === "HEAD") {
			// Hono answers HEAD with this handler and drops the body: say what
			// a GET would send and open nothing for a body nobody reads.
			c.header("Content-Type", "text/event-stream");
			streamHeaders(c);
			return c.body(null, 200);
		}
		const query = c.req.valid("query");
		const { expiresAt, owner } = identityOf(
			c,
			query.presence === "1",
			query.launcher === "1"
		);
		const resumeFrom = c.req.header("Last-Event-ID") ?? query.live;
		let slot: ReturnType<typeof takeLiveStream>;
		try {
			slot = takeLiveStream(owner);
		} catch (error) {
			c.header("Retry-After", String(LIVE_RETRY_AFTER_SECONDS));
			throw error;
		}
		// No error callback is handed to streamSSE: with one, Hono writes the
		// error's message to the client.
		const response = streamSSE(c, async (stream) => {
			await serveLiveStream(stream, slot, {
				hub: liveHub(),
				maxAgeMs: liveStreamLifetime(expiresAt),
				pageAgeMs: query.age,
				resumeFrom,
			});
		});
		streamHeaders(c);
		return response;
	}
);
