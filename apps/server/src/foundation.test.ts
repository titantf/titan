// Server foundation regressions: health probes, one session lookup per
// request, OpenAPI auth coverage (router-level `.use()` guards, machine
// tokens, tradebot) and the integrity-pinned API reference page.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "./testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { mongoose, UserModel } = await import("@hype/db");
const { createApp } = await import("./app");
const { auth } = await import("./services");
const { ENV } = await import("./env.server");
const {
	markDraining,
	markReady,
	reportGameRevWatcher,
	reportJobs,
	resetHealth,
} = await import("./lib/health");
const { SCALAR_SCRIPT } = await import("./lib/openapi");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

let cookie = "";

beforeAll(async () => {
	await resetTestDatabase();
	await UserModel.init();
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: "76561198000000777@steam.invalid",
			emailVerified: false,
			name: "foundation",
			role: "user",
		},
		{ method: "admin" }
	);
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	cookie = `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`;
}, 60_000);

afterAll(async () => {
	resetHealth();
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("health probes", () => {
	test("/livez answers without I/O, /readyz follows boot → ready → draining", async () => {
		resetHealth();
		const live = await app.request("/livez");
		expect(live.status).toBe(200);
		// Registered before the logging / header middleware.
		expect(live.headers.get("content-security-policy")).toBeNull();

		const booting = await app.request("/readyz");
		expect(booting.status).toBe(503);
		expect(await booting.text()).toContain("booting");

		markReady();
		const ready = await app.request("/readyz");
		expect(ready.status).toBe(200);
		expect(ready.headers.get("cache-control")).toBe("no-store");

		markDraining();
		const draining = await app.request("/readyz");
		expect(draining.status).toBe(503);
		expect(await draining.text()).toContain("draining");
		// Liveness is unaffected by draining.
		expect((await app.request("/livez")).status).toBe(200);
		resetHealth();
	});

	test("/healthz reports each check; an unavailable game rev watcher only degrades", async () => {
		resetHealth();
		const booting = await app.request("/healthz");
		expect(booting.status).toBe(503);
		expect(await booting.json()).toMatchObject({
			reason: "booting",
			status: "unavailable",
		});

		markReady();
		const ready = await app.request("/healthz");
		expect(ready.status).toBe(200);
		expect(ready.headers.get("cache-control")).toBe("no-store");
		// The test database is a replica-set primary (transactions, change streams).
		expect(await ready.json()).toEqual({
			checks: { database: "ok", gameRevWatcher: "disabled" },
			jobs: { overdue: [] },
			// No live layer in this process (GET /api/live not started here).
			live: null,
			reason: null,
			revWatcher: null,
			status: "ok",
		});

		reportGameRevWatcher(() => "unavailable");
		const degraded = await app.request("/healthz");
		expect(degraded.status).toBe(200);
		expect(await degraded.json()).toMatchObject({
			checks: { gameRevWatcher: "unavailable" },
			status: "degraded",
		});
		// Readiness stays green (the watcher reopens itself; alert on degraded).
		expect((await app.request("/readyz")).status).toBe(200);

		// A running watcher with an old backlog degrades too, and reports it.
		const lag = { lagMs: 45_000, lastRev: "1700000000000001", pending: 812 };
		reportGameRevWatcher(
			() => "running",
			() => lag
		);
		const lagging = await app.request("/healthz");
		expect(lagging.status).toBe(200);
		expect(await lagging.json()).toMatchObject({
			revWatcher: lag,
			status: "degraded",
		});

		// A job whose schedule stopped firing degrades (readiness stays green).
		resetHealth();
		markReady();
		reportJobs(() => Promise.resolve(["draw-jackpot"]));
		const overdue = await app.request("/healthz");
		expect(overdue.status).toBe(200);
		expect(await overdue.json()).toMatchObject({
			jobs: { overdue: ["draw-jackpot"] },
			status: "degraded",
		});
		expect((await app.request("/readyz")).status).toBe(200);
		resetHealth();
	});
});

const CACHE_ENTRIES = /^hype_cache_entries \d+$/m;

describe("/metrics", () => {
	test("Prometheus text with request counts by route pattern and job gauges", async () => {
		await app.request("/api/client-versions");
		const res = await app.request("/metrics");
		expect(res.status).toBe(200);
		expect(res.headers.get("content-type")).toContain("text/plain");
		const text = await res.text();
		expect(text).toContain(
			'hype_http_requests_total{method="GET",route="/api/client-versions",status="200"}'
		);
		expect(text).toContain(
			"# TYPE hype_http_request_duration_seconds histogram"
		);
		expect(text).toContain("hype_job_overdue{job=");
		// What tells objects, buffers and kept answers apart (#5724).
		for (const kind of ["committed", "external", "heap", "peak", "rss"]) {
			expect(text).toMatch(
				new RegExp(`hype_process_memory_bytes\\{kind="${kind}"\\} [1-9]`)
			);
		}
		expect(text).toMatch(CACHE_ENTRIES);
		// Not an /api route: the web tier never proxies it.
		expect(text).not.toContain('route="/metrics"');
	});
});

describe("session resolution", () => {
	test("an authenticated request resolves the Better Auth session once", async () => {
		const original = auth.api.getSession;
		let calls = 0;
		auth.api.getSession = ((...args: Parameters<typeof original>) => {
			calls += 1;
			return original(...args);
		}) as typeof original;
		try {
			const res = await app.request("/api/core/me", {
				headers: { cookie, origin: ORIGIN },
			});
			expect(res.status).toBe(200);
			expect(calls).toBe(1);
		} finally {
			auth.api.getSession = original;
		}
	});
});

interface Spec {
	components: { securitySchemes: Record<string, unknown> };
	paths: Record<string, Record<string, Record<string, unknown>>>;
}

describe("OpenAPI auth coverage", () => {
	let spec: Spec;
	beforeAll(async () => {
		spec = (await (await app.request("/api/openapi.json")).json()) as Spec;
	});

	const op = (path: string, method = "get") => spec.paths[path]?.[method] ?? {};

	test("router-level .use() guards cover the routes below and the mount root", () => {
		expect(op("/api/support/tickets").security).toEqual([{ session: [] }]);
		expect(op("/api/support/tickets", "post").security).toEqual([
			{ session: [] },
		]);
		expect(op("/api/support/reports").security).toEqual([{ session: [] }]);
		expect(op("/api/challenges/factory")["x-required-role"]).toBe("mod");
		expect(op("/api/progression/admin/overview")["x-required-role"]).toBe(
			"admin"
		);
		// A route-level guard still wins over the inherited one.
		expect(
			op("/api/challenges/factory/sets/{id}", "patch")["x-required-role"]
		).toBe("root");
	});

	test("tradebot routes keep their metadata (no router-level onError)", () => {
		const current = op("/api/tradebot/orders/current");
		expect(current["x-required-role"]).toBe("user");
		const create = op("/api/tradebot/orders", "post");
		expect(create.requestBody).toBeDefined();
		expect(op("/api/tradebot/admin/orders")["x-required-role"]).toBe("admin");
		expect(op("/api/tradebot/bot/orders/match").security).toEqual([
			{ bearer: [] },
		]);
	});

	test("the contracts hub lists the query fields it reads", () => {
		const { parameters = [] } = op("/api/progression/hub") as {
			parameters?: { name: string }[];
		};
		const names = parameters.map(({ name }) => name);
		expect(names).toEqual(expect.arrayContaining(["kind", "sort", "status"]));
	});

	test("machine-token routes declare the bearer scheme", () => {
		expect(spec.components.securitySchemes.bearer).toBeDefined();
		expect(op("/api/jobs").security).toEqual([{ bearer: [] }, { session: [] }]);
		expect(op("/api/jobs/{name}/run", "post").security).toEqual([
			{ bearer: [] },
			{ session: [] },
		]);
		expect(op("/api/servers/version/ci", "post").security).toEqual([
			{ bearer: [] },
		]);
		expect(op("/api/admin/discord/updates", "post").security).toEqual([
			{ bearer: [] },
		]);
		expect(op("/api/support/admin/tickets.rss").security).toEqual([
			{ session: [] },
			{ bearer: [] },
		]);
	});

	test("a token of its own is named: apps, partner servers, GitHub", () => {
		for (const path of ["/api/v1/servers", "/api/v1/players/{steamId}"]) {
			expect(op(path).security).toEqual([{ app: [] }]);
		}
		expect(op("/api/partner/v1/staff").security).toEqual([{ partner: [] }]);
		expect(op("/api/auth/oauth2/token", "post").security).toEqual([
			{ appClient: [] },
		]);
		expect(op("/api/auth/oauth2/userinfo").security).toEqual([{ player: [] }]);
	});

	test("no route has an empty sign-in list or a scheme nobody described", () => {
		const known = Object.keys(spec.components.securitySchemes);
		const wrong: string[] = [];
		for (const [path, methods] of Object.entries(spec.paths)) {
			for (const [method, { security }] of Object.entries(methods)) {
				if (security === undefined) {
					continue;
				}
				const names = (security as Record<string, unknown>[]).flatMap((s) =>
					Object.keys(s)
				);
				// `security: []` reads as "no sign-in needed".
				if (names.length === 0 || names.some((name) => !known.includes(name))) {
					wrong.push(`${method} ${path}`);
				}
			}
		}
		expect(wrong).toEqual([]);
	});

	test("every GET answering 401 to an anonymous caller is documented as secured", async () => {
		const undocumented: string[] = [];
		const OBJECT_ID = "0123456789abcdef01234567";
		for (const [path, methods] of Object.entries(spec.paths)) {
			// Game routes have their own harness (routes/game/authz.test.ts).
			if (!methods.get || path.startsWith("/api/game/")) {
				continue;
			}
			const url = path.replace(/\{[^}]+\}/g, OBJECT_ID);
			// biome-ignore lint/performance/noAwaitInLoops: sequential keeps the in-memory rate limits quiet
			const res = await app.request(url, { headers: { origin: ORIGIN } });
			if (res.status === 401 && !methods.get.security) {
				undocumented.push(path);
			}
		}
		expect(undocumented).toEqual([]);
	}, 120_000);
});

describe("API reference page", () => {
	test("loads Scalar with SRI and a CSP that allows only that script", async () => {
		const res = await app.request("/api/docs");
		expect(res.status).toBe(200);
		const html = await res.text();
		expect(html).toContain(`src="${SCALAR_SCRIPT.src}"`);
		expect(html).toContain(`integrity="${SCALAR_SCRIPT.integrity}"`);
		expect(html).toContain('crossorigin="anonymous"');
		const csp = res.headers.get("content-security-policy") ?? "";
		const scriptSrc = csp
			.split(";")
			.map((d) => d.trim())
			.find((d) => d.startsWith("script-src"));
		expect(scriptSrc).toBe(`script-src 'self' ${SCALAR_SCRIPT.src}`);
	});
});
