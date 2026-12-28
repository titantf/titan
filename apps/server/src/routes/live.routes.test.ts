// GET /api/live against the real app, real sessions and the real change
// stream of the test database: headers, who the stream is, audiences,
// session binding and resume. Caps and clean-up: live-limits.routes.test.ts.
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
// One client address per stream.
process.env.CLIENT_IP_HEADER = "x-real-ip";

const { mongoose, NotificationModel, ProfileModel, SessionModel, UserModel } =
	await import("@hype/db");
const { liveHub } = await import("../services/live/hub");
const { liveFeedState, startLive, stopLive } = await import(
	"../services/live/runtime"
);
const { sweepLiveSessions } = await import("../services/live/session-watch");
const { liveStreamCount } = await import("../services/live/streams");
const { errorCodeOf, liveHarness, topicsOf } = await import("./live-test-kit");
const { sleep, until } = await import("../services/live/test-helpers");
const { switchRuleOff, switchRuleOn } = await import("../testing/two-step");

type Person = import("./live-test-kit").LivePerson;

const kit = await liveHarness();
const { app, insertCoinflip, nextIp, notify, open, person, queueRcon } = kit;
const ORIGIN = kit.origin;
const errorOf = errorCodeOf;
/** The first lines of a stream. */
const STARTS_WITH_RETRY = /^retry: \d{4}\nevent: ready\nid: /;

let alice: Person;
let bob: Person;
let admin: Person;

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all(
		[UserModel, SessionModel, ProfileModel, NotificationModel].map((m) =>
			m.init()
		)
	);
	alice = await person("user");
	bob = await person("user");
	admin = await person("admin");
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

describe("the response", () => {
	test("is an event stream no proxy may buffer, cache or compress, and sets no cookie", async () => {
		const stream = await open(alice, "", { origin: ORIGIN });
		const { headers, status } = stream.res;
		expect(status).toBe(200);
		expect(headers.get("content-type")).toContain("text/event-stream");
		expect(headers.get("cache-control")).toBe("no-store, no-transform");
		expect(headers.get("x-accel-buffering")).toBe("no");
		expect(headers.get("content-encoding")).toBeNull();
		expect(headers.get("content-length")).toBeNull();
		expect(headers.get("etag")).toBeNull();
		expect(headers.get("set-cookie")).toBeNull();
		expect(headers.getSetCookie()).toEqual([]);
		// CORS as every other API route: the site's own origin, with credentials.
		expect(headers.get("access-control-allow-origin")).toBe(ORIGIN);
		expect(headers.get("access-control-allow-credentials")).toBe("true");
		expect(headers.get("x-content-type-options")).toBe("nosniff");
		const ready = await stream.ready();
		expect(ready.scopes).toEqual(["public", "own"]);
		expect(stream.text()).toMatch(STARTS_WITH_RETRY);
		// The id and `live` name the same place, each in its own sealed string.
		expect(liveHub().parse(stream.lastEventId())).toBe(
			liveHub().parse(ready.live)
		);
		expect(liveHub().parse(ready.live)).not.toBeNull();
	});

	test("HEAD says what a GET would send and opens nothing", async () => {
		const res = await app.request("/api/live", {
			headers: { cookie: alice.cookie, "x-real-ip": nextIp() },
			method: "HEAD",
		});
		expect(res.status).toBe(200);
		expect(res.headers.get("content-type")).toContain("text/event-stream");
		expect(res.headers.get("cache-control")).toBe("no-store, no-transform");
		expect(res.headers.get("set-cookie")).toBeNull();
		expect(await res.text()).toBe("");
		expect(liveStreamCount()).toBe(0);
		expect(liveHub().listenerCount()).toBe(0);
	});

	test("an origin the API does not trust gets no CORS grant", async () => {
		const stream = await open(alice, "", { origin: "https://evil.example" });
		expect(stream.res.headers.get("access-control-allow-origin")).toBeNull();
	});

	test("is documented in the OpenAPI description", async () => {
		interface Operation {
			responses: Partial<Record<string, { content?: object }>>;
		}
		const spec = (await (await app.request("/api/openapi.json")).json()) as {
			paths: Partial<Record<string, Partial<Record<string, Operation>>>>;
		};
		const operation = spec.paths["/api/live"]?.get;
		expect(Object.keys(operation?.responses["200"]?.content ?? {})).toEqual([
			"text/event-stream",
		]);
		expect(Object.keys(operation?.responses ?? {})).toEqual(
			expect.arrayContaining(["429", "503"])
		);
	});
});

describe("who the stream is", () => {
	test("signed out: public", async () => {
		expect((await (await open(null)).ready()).scopes).toEqual(["public"]);
	});

	test("a forged or unknown cookie is signed out", async () => {
		for (const cookie of [
			"hype.session_token=forged.signature",
			kit.cookieOf("no-such-session-token"),
			`${alice.cookie.slice(0, -3)}AAA`,
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one stream after another
			const stream = await open(null, "", { cookie });
			expect((await stream.ready()).scopes).toEqual(["public"]);
		}
	});

	test("signed in: public and own; an admin also admin", async () => {
		expect((await (await open(alice)).ready()).scopes).toEqual([
			"public",
			"own",
		]);
		expect((await (await open(admin)).ready()).scopes).toEqual([
			"public",
			"own",
			"admin",
		]);
	});

	test("a moderator is not an admin", async () => {
		const mod = await person("mod");
		expect((await (await open(mod)).ready()).scopes).toEqual(["public", "own"]);
	});

	test("the mobile app's session (cookie header, expo-origin) is the same user", async () => {
		const stream = await open(alice, "", { "expo-origin": "hype://" });
		expect((await stream.ready()).scopes).toEqual(["public", "own"]);
	});

	test("an in-game scoped session, even of an admin, gets public and own hints, never admin ones", async () => {
		const scoped = await person("admin", true);
		const stream = await open(scoped);
		expect(stream.res.status).toBe(200);
		expect((await stream.ready()).scopes).toEqual(["public", "own"]);
		await notify(scoped.id);
		await until(() => topicsOf(stream).includes("me"));
		await queueRcon();
		const number = await insertCoinflip();
		await until(() => topicsOf(stream).includes("coinflips"));
		await sleep(300);
		expect(stream.hints()).toContainEqual({ id: number, topic: "coinflips" });
		expect(topicsOf(stream).some((t) => t.startsWith("admin"))).toBe(false);
	});
});

describe("web presence", () => {
	const seenOnWeb = async (userId: string): Promise<Date | null> => {
		const profile = await ProfileModel.findOne({ userId }).lean<{
			lastSeenWebAt?: Date;
		}>();
		return profile?.lastSeenWebAt ?? null;
	};

	/** The user's web presence once it is written (looks for up to 5 s). */
	const seenSoon = async (userId: string): Promise<Date | null> => {
		for (let i = 0; i < 100; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: polling the database
			const seen = await seenOnWeb(userId);
			if (seen) {
				return seen;
			}
			await sleep(50);
		}
		return null;
	};

	test("a stream that asks for it marks its user present; no other stream does", async () => {
		const dana = await person("user");
		const erin = await person("user");
		const scoped = await person("user", true);
		expect(await seenOnWeb(dana.id)).toBeNull();
		// The desktop launcher and the mobile app send no `presence`.
		await (await open(erin)).ready();
		// An in-game session and a signed-out visitor are not "on the web".
		await (await open(scoped, "?presence=1")).ready();
		await (await open(null, "?presence=1")).ready();
		// The website.
		const before = Date.now();
		const stream = await open(dana, "?presence=1");
		expect((await stream.ready()).scopes).toEqual(["public", "own"]);
		const seen = await seenSoon(dana.id);
		expect(seen?.getTime()).toBeGreaterThanOrEqual(before - 1000);
		expect(await seenOnWeb(erin.id)).toBeNull();
		expect(await seenOnWeb(scoped.id)).toBeNull();
	});

	test("any other value of `presence` is refused before anything opens", async () => {
		for (const value of ["0", "true", "11", ""]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			const res = await app.request(`/api/live?presence=${value}`, {
				headers: { cookie: alice.cookie, "x-real-ip": nextIp() },
			});
			expect(res.status).toBe(400);
			expect(await errorOf(res)).toBe("VALIDATION_ERROR");
		}
		expect(liveStreamCount()).toBe(0);
	});
});

describe("audiences, with real changes", () => {
	test("own hints reach their user only, admin hints admins only, public hints everyone", async () => {
		const anon = await open(null);
		const a = await open(alice);
		const b = await open(bob);
		const staff = await open(admin);
		await Promise.all([anon, a, b, staff].map((stream) => stream.ready()));

		await notify(alice.id);
		await until(() => topicsOf(a).includes("me"), 5000, "alice's own hint");
		await queueRcon();
		await until(
			() => topicsOf(staff).includes("admin-rcon"),
			5000,
			"admin hint"
		);
		const number = await insertCoinflip();
		await until(
			() =>
				[anon, a, b, staff].every((stream) =>
					topicsOf(stream).includes("coinflips")
				),
			5000,
			"public hint"
		);
		// Give a wrong delivery time to arrive before the negative checks.
		await sleep(400);

		expect(anon.hints()).toEqual([{ id: number, topic: "coinflips" }]);
		expect(topicsOf(b)).toEqual(["coinflips"]);
		expect(topicsOf(a).sort()).toEqual(["coinflips", "me"]);
		// The admin hears staff topics and the public one, not alice's own.
		expect(topicsOf(staff).sort()).toEqual([
			"admin-activity",
			"admin-rcon",
			"coinflips",
		]);
		for (const stream of [anon, a, b, staff]) {
			const text = stream.text();
			// Hints only: no field of the rows, no user id.
			expect(text).not.toContain("never-on-the-stream");
			expect(text).not.toContain("123456");
			expect(text).not.toContain(alice.id);
			for (const event of stream.events) {
				expect(["ready", "hints", "reset"]).toContain(event.event);
			}
		}
	});
});

describe("bound to the session", () => {
	test("signing out ends the stream at once; the same cookie is then signed out", async () => {
		const carol = await person("user");
		const stream = await open(carol);
		expect((await stream.ready()).scopes).toEqual(["public", "own"]);
		const cursor = stream.lastEventId();
		await SessionModel.deleteOne({ token: carol.token });
		await until(() => stream.ended(), 5000, "stream end after sign-out");

		// What the browser does next: reconnect with the cookie it still has.
		await notify(carol.id);
		const again = await open(carol, "", { "last-event-id": cursor });
		const ready = await again.ready();
		expect(ready.scopes).toEqual(["public"]);
		const number = await insertCoinflip();
		await until(() => topicsOf(again).includes("coinflips"));
		await sleep(300);
		// Neither the replay nor the live part carries her own hints now.
		expect(again.hints()).toEqual([{ id: number, topic: "coinflips" }]);
	});

	test("an expired session is found by the sweep", async () => {
		const dave = await person("user");
		const stream = await open(dave);
		await stream.ready();
		expect(await sweepLiveSessions()).toBe(0);
		await SessionModel.updateOne(
			{ token: dave.token },
			{ $set: { expiresAt: new Date(Date.now() - 1000) } }
		);
		expect(await sweepLiveSessions()).toBe(1);
		await until(() => stream.ended(), 2000, "stream end after expiry");
	});

	test("an admin who loses the role loses the admin scope", async () => {
		const erin = await person("admin");
		const stream = await open(erin);
		expect((await stream.ready()).scopes).toContain("admin");
		await UserModel.updateOne({ _id: erin.id }, { $set: { role: "user" } });
		await until(() => stream.ended(), 5000, "stream end after role change");
		const again = await open(erin);
		expect((await again.ready()).scopes).toEqual(["public", "own"]);
		await queueRcon();
		await notify(erin.id);
		await until(() => topicsOf(again).includes("me"));
		await sleep(300);
		// Her own hints (the role change itself may be among them), nothing of staff.
		expect([...new Set(topicsOf(again))]).toEqual(["me"]);
	});

	test("an admin whose two-step sign-in is no longer good loses the stream", async () => {
		const gina = await person("admin");
		const stream = await open(gina);
		expect((await stream.ready()).scopes).toContain("admin");
		expect(await sweepLiveSessions()).toBe(0);
		await switchRuleOn();
		try {
			expect(await sweepLiveSessions()).toBe(1);
			await until(() => stream.ended(), 2000, "stream end at a closed gate");
			const again = await open(gina);
			expect((await again.ready()).scopes).toEqual(["public", "own"]);
			// A player's stream now: the sweep leaves it alone.
			expect(await sweepLiveSessions()).toBe(0);
		} finally {
			await switchRuleOff();
		}
	});

	test("another user's sign-out does not touch the stream", async () => {
		const frank = await person("user");
		const stream = await open(alice);
		await stream.ready();
		await SessionModel.deleteOne({ token: frank.token });
		await notify(alice.id);
		await until(() => topicsOf(stream).includes("me"));
		expect(stream.ended()).toBe(false);
	});
});

describe("resume", () => {
	test("Last-Event-ID and ?live= replay what was missed; a bad cursor is not an error", async () => {
		const first = await open(null);
		await first.ready();
		const seen = await insertCoinflip();
		await until(() => topicsOf(first).includes("coinflips"));
		const cursor = first.lastEventId();
		await first.close();

		const head = liveHub().head();
		const missed = await insertCoinflip();
		await until(() => liveHub().head() > head, 5000, "the missed change");
		await sleep(200);

		for (const [query, headers] of [
			["", { "last-event-id": cursor }],
			[`?live=${encodeURIComponent(cursor)}`, {}],
			// The header is the newer one: it wins over the URL's cursor.
			["?live=00000000.0", { "last-event-id": cursor }],
		] as [string, Record<string, string>][]) {
			// biome-ignore lint/performance/noAwaitInLoops: one stream after another
			const stream = await open(null, query, headers);
			const ready = await stream.ready();
			expect(ready.resumed).toBe(true);
			await until(() => stream.hints().length > 0, 5000, "replayed hint");
			expect(stream.hints()).toEqual([{ id: missed, topic: "coinflips" }]);
			expect(stream.hints()).not.toContainEqual({
				id: seen,
				topic: "coinflips",
			});
		}

		for (const query of ["?live=garbage", "?live=00000000.5", "?live="]) {
			// biome-ignore lint/performance/noAwaitInLoops: one stream after another
			const stream = await open(null, query);
			expect(stream.res.status).toBe(200);
			expect((await stream.ready()).resumed).toBe(false);
			await sleep(100);
			expect(stream.hints()).toEqual([]);
		}
	});

	test("?age= tells a page what changed since it began to load", async () => {
		const began = performance.now();
		const head = liveHub().head();
		const missed = await insertCoinflip();
		await until(() => liveHub().head() > head, 5000, "the missed change");
		const age = Math.ceil(performance.now() - began);
		const stream = await open(null, `?age=${age}`);
		expect((await stream.ready()).resumed).toBe(true);
		await until(() => stream.hints().length > 0, 5000, "replayed hint");
		expect(stream.hints()).toContainEqual({ id: missed, topic: "coinflips" });
	});

	test("an age that is no age is refused", async () => {
		for (const age of ["-1", "1.5", "60001", "soon"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			const res = await app.request(`/api/live?age=${age}`, {
				headers: { "x-real-ip": nextIp() },
			});
			expect(res.status).toBe(400);
		}
	});

	test("an over-long cursor is refused before anything opens", async () => {
		const res = await app.request(`/api/live?live=${"a".repeat(65)}`, {
			headers: { "x-real-ip": nextIp() },
		});
		expect(res.status).toBe(400);
		expect(await errorOf(res)).toBe("VALIDATION_ERROR");
	});
});
