// The client the mobile app and the desktop launcher share
// (`@hype/contracts/live-connection`, with parsing, `Last-Event-ID` resume
// and status) run against the real route and the real change stream. Only the
// transport is the test's: the apps read the same bytes through
// XMLHttpRequest (apps/native/lib/live-xhr.ts) and reqwest
// (apps/desktop/src-tauri/src/live.rs).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.GAME_REV_WATCHER = "false";
process.env.CLIENT_IP_HEADER = "x-real-ip";

const { LIVE_TOPICS } = await import("@hype/contracts/live");
const { createLiveConnection } = await import(
	"@hype/contracts/live-connection"
);
const { CoinflipModel, mongoose, NotificationModel, ProfileModel, UserModel } =
	await import("@hype/db");
const { createApp } = await import("../app");
const { auth } = await import("../services");
const { ENV } = await import("../env.server");
const { makeUser, mintSession } = await import("../authz/personas");
const { sessionCookie } = await import("../testing/session-users");
const { liveFeedState, startLive, stopLive } = await import(
	"../services/live/runtime"
);
const { liveStreamCount } = await import("../services/live/streams");
const { liveTopicRoutes } = await import("../services/live/topic-routes");
const { until } = await import("../services/live/test-helpers");

type LiveTransport = Parameters<typeof createLiveConnection>[0]["transport"];
type LiveHint = Parameters<
	Parameters<typeof createLiveConnection>[0]["onHints"]
>[0][number];

const app = createApp();
const env = {
	auth,
	origin: new URL(ENV.BETTER_AUTH_URL).origin,
	secret: ENV.BETTER_AUTH_SECRET,
};

/** A sealed cursor (services/live/cursor.ts): the clients only hand it back. */
const CURSOR_RE = /^[A-Za-z0-9_-]{22}$/u;

/** Stop reading; a reader that already ended has nothing to cancel. */
const cancelQuietly = (reader: { cancel: () => Promise<void> }) =>
	reader.cancel().catch(() => undefined);

/** `GET /api/live` over the in-process app, as a transport of the shared client. */
function appTransport(cookieHeader: string | null, sent: (string | null)[]) {
	const transport: LiveTransport = {
		open(lastEventId, handlers) {
			sent.push(lastEventId);
			let cancel: () => void = () => undefined;
			let closed = false;
			(async () => {
				const res = await app.request("/api/live", {
					headers: {
						accept: "text/event-stream",
						"x-real-ip": "198.51.100.200",
						...(cookieHeader ? { cookie: cookieHeader } : {}),
						...(lastEventId ? { "last-event-id": lastEventId } : {}),
					},
				});
				const reader = res.body?.getReader();
				const stream =
					res.status === 200 &&
					(res.headers.get("content-type") ?? "").includes("text/event-stream");
				if (!(stream && reader)) {
					handlers.onEnd({
						retryAfter: res.headers.get("retry-after"),
						status: res.status,
					});
					return;
				}
				cancel = () => {
					cancelQuietly(reader);
				};
				if (closed) {
					cancel();
					return;
				}
				handlers.onOpen();
				const decoder = new TextDecoder();
				let done = false;
				while (!done) {
					// biome-ignore lint/performance/noAwaitInLoops: reading a stream in order
					const chunk = await reader.read();
					({ done } = chunk);
					if (chunk.value) {
						handlers.onText(decoder.decode(chunk.value, { stream: true }));
					}
				}
				handlers.onEnd({ retryAfter: null, status: 200 });
			})().catch(() => handlers.onEnd({ retryAfter: null, status: 0 }));
			return () => {
				closed = true;
				cancel();
			};
		},
	};
	return transport;
}

let cookie: string;
let userId: string;

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all(
		[UserModel, ProfileModel, NotificationModel].map((m) => m.init())
	);
	userId = (await makeUser(env, "user", "live-client")).id;
	cookie = sessionCookie(await mintSession(env, userId), env.secret);
	await startLive();
	await until(() => liveFeedState() === "live", 10_000, "live feed");
}, 120_000);

afterAll(async () => {
	await stopLive();
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("the shared client against GET /api/live", () => {
	test("opens, receives public and own hints, and resumes with Last-Event-ID without a refetch", async () => {
		const sent: (string | null)[] = [];
		const hints: LiveHint[] = [];
		let resyncs = 0;
		const connection = createLiveConnection({
			onHints: (batch) => hints.push(...batch),
			onResync: () => {
				resyncs += 1;
			},
			transport: appTransport(cookie, sent),
		});
		expect(connection.getStatus()).toBe("paused");
		connection.start();
		await until(() => connection.getStatus() === "open", 5000, "status open");
		// First connect: no cursor, so the client refetches once.
		expect(sent).toEqual([null]);
		expect(resyncs).toBe(1);

		await CoinflipModel.collection.insertOne({ number: 4711 });
		await NotificationModel.collection.insertOne({
			read: false,
			recipientId: new mongoose.Types.ObjectId(userId),
			type: "test.live",
		});
		await until(
			() =>
				hints.some((hint) => hint.topic === "coinflips") &&
				hints.some((hint) => hint.topic === "me"),
			5000,
			"hints"
		);
		expect(hints).toContainEqual({ id: "4711", topic: "coinflips" });
		expect(hints).toContainEqual({ topic: "me" });
		const { cursor } = connection;
		expect(cursor).toMatch(CURSOR_RE);

		// The connection drops; the client opens it again from its cursor.
		connection.restart();
		await until(() => sent.length === 2, 5000, "second connect");
		await until(() => connection.getStatus() === "open", 5000, "open again");
		expect(sent[1]).toBe(cursor);
		expect(resyncs).toBe(1);

		connection.stop();
		expect(connection.getStatus()).toBe("paused");
		await until(() => liveStreamCount() === 0, 5000, "stream released");
	});

	test("signed out, the same client gets public hints only", async () => {
		const hints: LiveHint[] = [];
		const connection = createLiveConnection({
			onHints: (batch) => hints.push(...batch),
			onResync: () => undefined,
			transport: appTransport(null, []),
		});
		connection.start();
		await until(() => connection.getStatus() === "open", 5000, "status open");
		await NotificationModel.collection.insertOne({
			read: false,
			recipientId: new mongoose.Types.ObjectId(userId),
			type: "test.live",
		});
		await CoinflipModel.collection.insertOne({ number: 4712 });
		await until(() => hints.length > 0, 5000, "public hint");
		await new Promise((resolve) => setTimeout(resolve, 400));
		expect(hints).toEqual([{ id: "4712", topic: "coinflips" }]);
		connection.stop();
		await until(() => liveStreamCount() === 0, 5000, "stream released");
	});
});

describe("the topics the clients know", () => {
	test("every topic the server can send is a topic of the shared contract", () => {
		const known = new Set<string>(LIVE_TOPICS);
		const doc = { number: 1, visibility: "public" };
		for (const route of liveTopicRoutes()) {
			for (const operationType of route.operations) {
				const specs =
					route.hints?.(doc, {
						_id: 1,
						documentKey: { _id: "0".repeat(24) },
						ns: { coll: route.collection },
						operationType,
					}) ?? [];
				for (const spec of specs) {
					expect(known.has(spec.topic)).toBe(true);
				}
			}
		}
	});
});
