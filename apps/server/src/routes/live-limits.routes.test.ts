// GET /api/live against the real app: the caps on open streams, clean-up
// when clients leave, and what happens while the hint feed is not running.
import {
	afterAll,
	afterEach,
	beforeAll,
	describe,
	expect,
	test,
} from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.GAME_REV_WATCHER = "false";
// One client address per stream (the cap per address is tested on purpose).
process.env.CLIENT_IP_HEADER = "x-real-ip";

const { mongoose, ProfileModel, SessionModel, UserModel } = await import(
	"@hype/db"
);
const { liveHub } = await import("../services/live/hub");
const { liveFeedState, startLive, stopLive } = await import(
	"../services/live/runtime"
);
const {
	LIVE_RETRY_AFTER_SECONDS,
	LIVE_STREAMS_PER_IP,
	LIVE_STREAMS_PER_SESSION,
	liveStreamCount,
} = await import("../services/live/streams");
const { LIVE_FEED_RETRY_AFTER_SECONDS } = await import("./live");
const { errorCodeOf, liveHarness } = await import("./live-test-kit");
const { until } = await import("../services/live/test-helpers");

type Person = import("./live-test-kit").LivePerson;
type Opened = import("./live-test-kit").OpenedStream;

const kit = await liveHarness();
const { app, nextIp, open, person } = kit;
const errorOf = errorCodeOf;

let alice: Person;

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all(
		[UserModel, SessionModel, ProfileModel].map((m) => m.init())
	);
	alice = await person("user");
	await startLive();
	await until(() => liveFeedState() === "live", 10_000, "live feed");
}, 120_000);

afterEach(async () => {
	await kit.closeAll();
	// Every stream that ends gives back its slot and its hub listener.
	await until(
		() => liveStreamCount() === 0 && liveHub().listenerCount() === 0,
		5000,
		"streams released"
	);
});

afterAll(async () => {
	await stopLive();
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("limits", () => {
	test("streams per session", async () => {
		const grace = await person("user");
		const opened: Opened[] = [];
		for (let i = 0; i < LIVE_STREAMS_PER_SESSION; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one stream after another
			opened.push(await open(grace));
		}
		expect(opened.every((stream) => stream.res.status === 200)).toBe(true);
		const refused = await open(grace);
		expect(refused.res.status).toBe(429);
		expect(refused.res.headers.get("retry-after")).toBe(
			String(LIVE_RETRY_AFTER_SECONDS)
		);
		expect(await errorOf(refused.res)).toBe("RATE_LIMITED");
		// A second session of the same user is another browser: it fits.
		const other = kit.cookieOf(await kit.newSession(grace.id));
		expect((await open(null, "", { cookie: other })).res.status).toBe(200);
		// A stream that ends frees its place.
		await opened[0]?.close();
		await until(() => liveStreamCount() === LIVE_STREAMS_PER_SESSION);
		expect((await open(grace)).res.status).toBe(200);
	});

	test("streams per address", async () => {
		const ip = "203.0.113.77";
		for (let i = 0; i < LIVE_STREAMS_PER_IP; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one stream after another
			const stream = await open(null, "", { "x-real-ip": ip });
			expect(stream.res.status).toBe(200);
		}
		const refused = await open(null, "", { "x-real-ip": ip });
		expect(refused.res.status).toBe(429);
		expect(await errorOf(refused.res)).toBe("RATE_LIMITED");
		expect((await open(null)).res.status).toBe(200);
	});
});

describe("clean-up", () => {
	test("a client that leaves gives back its slot and its hub listener", async () => {
		const before = liveHub().listenerCount();
		// Ten signed-in users with one stream each (one session alone would
		// hit its own cap) and ten signed-out streams.
		const people: Person[] = [];
		for (let i = 0; i < 10; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one user after another
			people.push(await person("user"));
		}
		const opened = await Promise.all(
			people.flatMap((someone) => [open(someone), open(null)])
		);
		await Promise.all(opened.map((stream) => stream.ready()));
		expect(liveStreamCount()).toBe(20);
		expect(liveHub().listenerCount()).toBe(before + 20);
		await Promise.all(opened.map((stream) => stream.close()));
		await until(() => liveStreamCount() === 0, 5000, "slots released");
		expect(liveHub().listenerCount()).toBe(before);
	});
});

describe("when the hint feed is not running", () => {
	test("open streams end, new ones get 503 with Retry-After, and it comes back", async () => {
		const stream = await open(alice);
		await stream.ready();
		await stopLive();
		await until(() => stream.ended(), 5000, "stream end when the feed stops");
		expect(liveFeedState()).toBe("stopped");
		const res = await app.request("/api/live", {
			headers: { cookie: alice.cookie, "x-real-ip": nextIp() },
		});
		expect(res.status).toBe(503);
		expect(res.headers.get("retry-after")).toBe(
			String(LIVE_FEED_RETRY_AFTER_SECONDS)
		);
		expect(await errorOf(res)).toBe("LIVE_UNAVAILABLE");
		expect(liveStreamCount()).toBe(0);

		await startLive();
		await until(() => liveFeedState() === "live", 10_000, "live feed again");
		const again = await open(alice, "", {
			"last-event-id": stream.lastEventId(),
		});
		expect(again.res.status).toBe(200);
		// Changes made while the feed was stopped were not seen: the cursor
		// from before is not replayed, the client refetches.
		const ready = await again.ready();
		expect(ready.resumed).toBe(false);
		expect(ready.scopes).toEqual(["public", "own"]);
		expect(liveHub().parse(ready.live)).toBe(liveHub().head());
	});
});
