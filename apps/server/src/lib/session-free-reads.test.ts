// Session-free public reads (performance review, finding 4 step 1): the
// session middleware loads no session for a GET of a viewer-independent
// endpoint (`SESSION_FREE_READS`, lib/http.ts), so a handler on that list
// always sees `user`, `session` and `profile` as null. Pinned here:
//   - the skip itself (no session lookup for the listed GETs, the lookup
//     stays for every other method and every neighbouring path);
//   - every listed handler really ignores the viewer: the walk runs each one
//     with a root user in the context and fails when it reads the user, the
//     session or the profile (also through requireUser, requireRole or a
//     per-user rate limit), or resolves the session itself;
//   - a `:param` entry can not swallow a viewer-dependent sibling route.
import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";

import type { AuthSession, AuthUser } from "@hype/auth";
import { Hono } from "hono";
import { matchedRoutes } from "hono/route";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";
import type { AppEnv, ProfileDoc } from "./http";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { mongoose, ProfileModel, SessionModel, UserModel } = await import(
	"@hype/db"
);
const { PUBLIC_READS } = await import("@hype/contracts/public-reads");
const { createApp } = await import("../app");
const { ENV } = await import("../env.server");
const { auth } = await import("../services");
const { apiRoutes } = await import("../routes");
const { makeUser, mintSession } = await import("../authz/personas");
const { sessionCookie } = await import("../testing/session-users");
const { isSessionFreeRead, onError, scopeAllows, SESSION_FREE_READS } =
	await import("./http");
const { routeMetaOf } = await import("./route-meta");
const { heldOffBy } = await import("./feature-gate");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const env = { auth, origin: ORIGIN, secret: ENV.BETTER_AUTH_SECRET };
const PARAM_RE = /:\w+/gu;
const SESSION_KEYS = new Set(["user", "session", "profile"]);

/** A request path for a listed pattern (`:param` segments filled in). */
function concrete(pattern: string): string {
	const sample = PUBLIC_READS.find((entry) => entry.path === pattern)?.sample;
	return sample ?? pattern.replace(PARAM_RE, "sample-1");
}

let root: { id: string; steamId: string };
let rootCookie = "";
let scopedCookie = "";

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all(
		[UserModel, SessionModel, ProfileModel].map((m) => m.init())
	);
	root = await makeUser(env, "root", "session-free-root");
	rootCookie = sessionCookie(await mintSession(env, root.id), env.secret);
	scopedCookie = sessionCookie(
		await mintSession(env, root.id, true),
		env.secret
	);
}, 60_000);

afterAll(async () => {
	await mongoose.connection.asPromise();
	// Let the models' index builds finish, or they recreate the database.
	await Promise.all(
		Object.values(mongoose.models).map((m) => m.init().catch(() => undefined))
	);
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

/** Session lookups (`auth.api.getSession`) made while `run` is in flight. */
async function sessionLookups(run: () => unknown): Promise<number> {
	const spy = spyOn(auth.api, "getSession");
	try {
		await run();
		return spy.mock.calls.length;
	} finally {
		spy.mockRestore();
	}
}

/**
 * The API routes behind a middleware that puts a root user, a session and a
 * profile in the context and records every read of them (`c.get(...)` and
 * `c.var`). The real session middleware is left out on purpose: the walk asks
 * what a handler would do with a viewer, not whether one was loaded.
 */
function spiedRoutes(reads: string[], answeredBy: string[] = []) {
	const user = {
		id: root.id,
		name: "session-free-root",
		role: "root",
		steamId: root.steamId,
	} as unknown as AuthUser;
	const session = { token: "walk", userId: root.id } as unknown as AuthSession;
	const profile = {
		steamId: root.steamId,
		userId: root.id,
	} as unknown as ProfileDoc;
	const spied = new Hono<AppEnv>();
	spied.use("*", async (c, next) => {
		c.set("user", user);
		c.set("session", session);
		c.set("profile", profile);
		const { get } = c;
		const note = (key: unknown) => {
			if (typeof key === "string" && SESSION_KEYS.has(key)) {
				reads.push(key);
			}
		};
		c.get = ((key: string) => {
			note(key);
			return get(key as never);
		}) as typeof c.get;
		Object.defineProperty(c, "var", {
			get: () =>
				new Proxy(
					{},
					{
						get: (_target, key) => {
							note(key);
							return get(key as never);
						},
					}
				),
		});
		await next();
		// The route whose handler ran last, which is the one that answered.
		answeredBy.push(matchedRoutes(c)[c.req.routeIndex]?.path ?? "");
	});
	spied.route("/api", apiRoutes);
	spied.onError(onError);
	return spied;
}

describe("the session middleware skips viewer-independent public reads", () => {
	test("the list is PUBLIC_READS plus the two polled feeds", () => {
		expect([...SESSION_FREE_READS].sort()).toEqual(
			[
				...PUBLIC_READS.map((entry) => entry.path),
				"/api/servers",
				"/api/core/activities",
			].sort()
		);
	});

	test("a GET or HEAD of a listed path looks up no session, cookie or not", async () => {
		for (const pattern of SESSION_FREE_READS) {
			const path = concrete(pattern);
			for (const method of ["GET", "HEAD"]) {
				for (const cookie of [rootCookie, scopedCookie, ""]) {
					// biome-ignore lint/performance/noAwaitInLoops: one spy at a time
					const lookups = await sessionLookups(() =>
						app.request(path, {
							headers: cookie ? { cookie } : {},
							method,
						})
					);
					expect(`${method} ${path} → ${lookups}`).toBe(
						`${method} ${path} → 0`
					);
				}
			}
		}
	}, 120_000);

	test("the answer is the signed-out answer", async () => {
		for (const pattern of SESSION_FREE_READS) {
			const path = concrete(pattern);
			// biome-ignore lint/performance/noAwaitInLoops: sequential on purpose
			const anon = await app.request(path);
			const signedIn = await app.request(path, {
				headers: { cookie: rootCookie },
			});
			const scoped = await app.request(path, {
				headers: { cookie: scopedCookie },
			});
			expect(`${path} → ${signedIn.status}`).toBe(`${path} → ${anon.status}`);
			expect(`${path} → ${scoped.status}`).toBe(`${path} → ${anon.status}`);
			expect([401, 403]).not.toContain(anon.status);
		}
	}, 120_000);

	test("other methods and neighbouring paths still load the session", async () => {
		const probes: [string, string][] = [
			["GET", "/api/core/viewer"],
			["GET", "/api/core/home"],
			["GET", "/api/servers/"],
			["GET", "/api/servers/top"],
			["GET", "/api/servers/favorites"],
			["GET", "/api/market/listings/mine"],
			["GET", "/api/progression/seasons/me"],
			["GET", "/api/progression/seasons/1/leaderboard/x"],
			["POST", "/api/forum/categories"],
			["POST", "/api/workshop/filters"],
			["DELETE", "/api/core/activities"],
		];
		for (const [method, path] of probes) {
			// biome-ignore lint/performance/noAwaitInLoops: one spy at a time
			// biome-ignore lint/suspicious/noLoopFunc: the callback runs and is awaited inside this iteration; rootCookie is set once in beforeAll
			const lookups = await sessionLookups(() =>
				app.request(path, {
					headers: { cookie: rootCookie, origin: ORIGIN },
					method,
				})
			);
			expect(`${method} ${path} → ${lookups > 0}`).toBe(
				`${method} ${path} → true`
			);
		}
	});

	test("a signed-in viewer is still a viewer everywhere else", async () => {
		const viewer = await app.request("/api/core/viewer", {
			headers: { cookie: rootCookie },
		});
		expect(viewer.status).toBe(200);
		expect(((await viewer.json()) as { user: { id: string } }).user.id).toBe(
			root.id
		);
		const mine = await app.request("/api/market/listings/mine", {
			headers: { cookie: rootCookie },
		});
		expect(mine.status).toBe(200);
		const anonMine = await app.request("/api/market/listings/mine");
		expect(anonMine.status).toBe(401);
	});

	test("a scoped session keeps its 403 outside the allow-list and the public reads", async () => {
		const home = await app.request("/api/core/home", {
			headers: { cookie: scopedCookie },
		});
		expect(home.status).toBe(403);
		expect(
			((await home.json()) as { error: { code: string } }).error.code
		).toBe("SCOPE");
		expect(scopeAllows("GET", "/api/core/home")).toBe(false);
		expect(scopeAllows("GET", "/api/core/activities")).toBe(true);
		expect(scopeAllows("HEAD", "/api/servers")).toBe(true);
		expect(scopeAllows("POST", "/api/forum/categories")).toBe(false);
		expect(scopeAllows("GET", "/api/market/listings/mine")).toBe(false);
	});

	test("only the exact GET path is session-free", () => {
		expect(isSessionFreeRead("GET", "/api/servers")).toBe(true);
		expect(isSessionFreeRead("HEAD", "/api/servers")).toBe(true);
		expect(
			isSessionFreeRead("GET", "/api/progression/seasons/1/leaderboard")
		).toBe(true);
		for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS", "get"]) {
			expect(isSessionFreeRead(method, "/api/servers")).toBe(false);
		}
		for (const path of [
			"/api/servers/",
			"/api//servers",
			"/api/servers/top",
			"/api/Servers",
			"/api/core/activities/x",
			"/api/progression/seasons//leaderboard",
			"/api/progression/seasons/1/leaderboard/x",
			"/api/progression/seasons/me",
			"/api/market/listings/mine",
			"/api/core/viewer",
			"/api/core/me",
		]) {
			expect(`${path} → ${isSessionFreeRead("GET", path)}`).toBe(
				`${path} → false`
			);
		}
	});
});

describe("every session-free read ignores the viewer", () => {
	test("each listed pattern is a registered GET route", () => {
		const registered = new Set(
			app.routes.filter((r) => r.method === "GET").map((r) => r.path)
		);
		expect(SESSION_FREE_READS.filter((p) => !registered.has(p))).toEqual([]);
	});

	test("no other GET route is swallowed by a listed pattern", () => {
		const listed = new Set(SESSION_FREE_READS);
		const swallowed = app.routes
			.filter(
				(r) =>
					(r.method === "GET" || r.method === "ALL") &&
					!r.path.includes("*") &&
					!listed.has(r.path) &&
					isSessionFreeRead("GET", r.path)
			)
			.map((r) => `${r.method} ${r.path}`);
		expect(swallowed).toEqual([]);
	});

	test("the router reaches each listed route first, through no auth gate", () => {
		const problems: string[] = [];
		for (const pattern of SESSION_FREE_READS) {
			const [matches] = app.router.match("GET", concrete(pattern));
			const routes = matches.map(([[handler, route]]) => ({ handler, route }));
			// Handlers run in registration order and the listed route answers,
			// so what is registered after it (a catch-all `/:id`) never runs:
			// the walk below proves which route answered.
			const last = routes.findLastIndex((m) => m.route.path === pattern);
			for (const { handler, route } of routes.slice(0, last + 1)) {
				if (routeMetaOf(handler)?.kind === "auth") {
					problems.push(`${pattern}: auth middleware on ${route.path}`);
				}
				if (!route.path.endsWith("*") && route.path !== pattern) {
					problems.push(`${pattern}: ${route.path} runs first`);
				}
			}
		}
		expect(problems).toEqual([]);
	});

	test("the walk notices a handler that reads the viewer", async () => {
		for (const path of [
			"/api/core/viewer",
			"/api/core/home",
			"/api/market/listings/mine",
			"/api/progression/seasons/me",
		]) {
			const reads: string[] = [];
			// biome-ignore lint/performance/noAwaitInLoops: sequential on purpose
			await spiedRoutes(reads).request(path);
			expect(`${path} → ${reads.length > 0}`).toBe(`${path} → true`);
		}
	});

	test("no listed handler reads the user, the session or the profile", async () => {
		const offenders: string[] = [];
		for (const pattern of SESSION_FREE_READS) {
			const path = concrete(pattern);
			if (heldOffBy(path)) {
				// Off by default (404 FEATURE_OFF to everyone, before any handler):
				// security/feature-gates.test.ts.
				continue;
			}
			const reads: string[] = [];
			const answeredBy: string[] = [];
			// biome-ignore lint/performance/noAwaitInLoops: one spy at a time
			// biome-ignore lint/suspicious/noLoopFunc: the callback runs and is awaited inside this iteration; rootCookie is set once in beforeAll
			const lookups = await sessionLookups(async () => {
				const res = await spiedRoutes(reads, answeredBy).request(path, {
					headers: { cookie: rootCookie },
				});
				if (res.status >= 500) {
					offenders.push(`${pattern}: answered ${res.status}`);
				}
			});
			if (answeredBy.join() !== pattern) {
				offenders.push(`${pattern}: answered by ${answeredBy.join()}`);
			}
			if (reads.length > 0) {
				offenders.push(`${pattern}: read ${[...new Set(reads)].join(", ")}`);
			}
			if (lookups > 0) {
				offenders.push(`${pattern}: resolved the session itself`);
			}
		}
		expect(offenders).toEqual([]);
	}, 120_000);
});
