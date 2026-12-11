// Reading `GET /api/live` in the route suites: one stream over
// `app.request`, parsed with the SSE parser the native and desktop clients
// use. Test-only.
import type { SseEvent } from "@hype/contracts/live-sse";
import { createSseParser } from "@hype/contracts/live-sse";

import { until } from "../services/live/test-helpers";

export interface OpenedStream {
	/** Cancel the response body (what a client that leaves does). */
	close: () => Promise<void>;
	/** True once the server ended the body, or the client cancelled it. */
	ended: () => boolean;
	events: SseEvent[];
	/** Hints of every `hints` event so far. */
	hints: () => { id?: string; topic: string }[];
	lastEventId: () => string;
	/** The `ready` event's data (the stream's first event). */
	ready: () => Promise<{ live: string; resumed: boolean; scopes: string[] }>;
	res: Response;
	/** Everything received, as text. */
	text: () => string;
}

interface RequestApp {
	request: (path: string, init?: RequestInit) => Response | Promise<Response>;
}

/** Open the stream. A response that is not a stream comes back with an ended, empty reader. */
export async function openStream(
	app: RequestApp,
	headers: Record<string, string>,
	query = ""
): Promise<OpenedStream> {
	const res = await app.request(`/api/live${query}`, { headers });
	const events: SseEvent[] = [];
	const parser = createSseParser();
	const decoder = new TextDecoder();
	let text = "";
	let ended = false;
	const streaming =
		res.status === 200 &&
		(res.headers.get("content-type") ?? "").includes("text/event-stream");
	const reader = streaming ? res.body?.getReader() : undefined;
	const pump = (async () => {
		try {
			while (reader) {
				// biome-ignore lint/performance/noAwaitInLoops: reading a stream in order
				const { done, value } = await reader.read();
				if (done) {
					break;
				}
				const chunk = decoder.decode(value, { stream: true });
				text += chunk;
				events.push(...parser.feed(chunk));
			}
		} catch {
			// cancelled
		}
		ended = true;
	})();
	return {
		close: async () => {
			await reader?.cancel().catch(() => undefined);
			await pump;
		},
		ended: () => ended,
		events,
		hints: () =>
			events
				.filter((event) => event.event === "hints")
				.flatMap(
					(event) =>
						(
							JSON.parse(event.data) as {
								hints: { id?: string; topic: string }[];
							}
						).hints
				),
		lastEventId: () => parser.lastEventId,
		ready: async () => {
			await until(() => events.length > 0 || ended, 5000, "ready event");
			const [first] = events;
			if (first?.event !== "ready") {
				throw new Error(`first event is ${first?.event ?? "missing"}`);
			}
			return JSON.parse(first.data) as {
				live: string;
				resumed: boolean;
				scopes: string[];
			};
		},
		res,
		text: () => text,
	};
}

export interface LivePerson {
	cookie: string;
	id: string;
	token: string;
}

/**
 * The app, signed-in people and real changes for the live route suites.
 * Call after the suite set its `process.env` (the app is imported here).
 */
export async function liveHarness() {
	const { CoinflipModel, mongoose, NotificationModel, RconCommandModel } =
		await import("@hype/db");
	const { createApp } = await import("../app");
	const { auth } = await import("../services");
	const { ENV } = await import("../env.server");
	const { makeUser, mintSession } = await import("../authz/personas");
	const { sessionCookie } = await import("../testing/session-users");

	const app = createApp();
	const { origin } = new URL(ENV.BETTER_AUTH_URL);
	const env = { auth, origin, secret: ENV.BETTER_AUTH_SECRET };
	const streams: OpenedStream[] = [];
	let ipSeq = 0;
	let coinflipNumber = 9000;

	const nextIp = () => {
		ipSeq += 1;
		return `198.51.${Math.floor(ipSeq / 250)}.${(ipSeq % 250) + 1}`;
	};

	return {
		app,
		/** Close every stream the suite opened (afterEach). */
		closeAll: async () => {
			await Promise.all(streams.splice(0).map((stream) => stream.close()));
		},
		/** `Cookie` header of a session token. */
		cookieOf: (token: string) => sessionCookie(token, env.secret),
		/** A public change: a coinflip row. Returns its public number. */
		insertCoinflip: async (): Promise<string> => {
			coinflipNumber += 1;
			await CoinflipModel.collection.insertOne({
				ended: false,
				hostSum: 123_456,
				number: coinflipNumber,
				serverSeed: "never-on-the-stream",
			});
			return String(coinflipNumber);
		},
		/** Another session of the same user (another browser). */
		newSession: (userId: string) => mintSession(env, userId),
		nextIp,
		/** An own change: a notification for `userId`. */
		notify: (userId: string) =>
			NotificationModel.collection.insertOne({
				createdAt: new Date(),
				message: "never-on-the-stream",
				read: false,
				recipientId: new mongoose.Types.ObjectId(userId),
				type: "test.live",
				viewed: false,
			}),
		/** Open a stream as `who` (null: signed out), from a fresh address. */
		open: async (
			who: LivePerson | null,
			query = "",
			headers: Record<string, string> = {}
		): Promise<OpenedStream> => {
			const stream = await openStream(
				app,
				{
					accept: "text/event-stream",
					"x-real-ip": nextIp(),
					...(who ? { cookie: who.cookie } : {}),
					...headers,
				},
				query
			);
			streams.push(stream);
			return stream;
		},
		origin,
		/** A user with `role` and a session (`scoped` means an in-game session). */
		person: async (role: string, scoped = false): Promise<LivePerson> => {
			const { id } = await makeUser(env, role, `live-${role}`);
			const token = await mintSession(env, id, scoped);
			return { cookie: sessionCookie(token, env.secret), id, token };
		},
		/** An admin change: a queued console command. */
		queueRcon: () =>
			RconCommandModel.collection.insertOne({
				command: "never-on-the-stream",
				createdAt: new Date(),
				issued: false,
				serverId: new mongoose.Types.ObjectId(),
			}),
	};
}

export const topicsOf = (stream: OpenedStream): string[] =>
	stream.hints().map((hint) => hint.topic);

export const errorCodeOf = async (res: Response): Promise<string> =>
	((await res.json()) as { error: { code: string } }).error.code;
