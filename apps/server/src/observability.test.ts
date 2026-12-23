// Observability of the HTTP layer: request id correlation, wide event context
// (route, client, user role, idempotency, economy), PII redaction, the staff
// audit trail (explicit entries, generic fallback, route-table coverage),
// webhook and Polar failure events, and Better Auth's origin check under test.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "./testing/db";

const DB_URL = SERVER_TEST_DB_URL;
process.env.DATABASE_URL = DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	ForumThreadModel,
	GAME_SERVER_REGIONS,
	IdempotencyRecordModel,
	mongoose,
	ProfileModel,
	ServerLogModel,
	UserModel,
} = await import("@hype/db");
const { hasRole } = await import("@hype/auth");
const { initLogger, log } = await import("evlog");
const { createApp } = await import("./app");
const { auth } = await import("./services");
const { ENV } = await import("./env.server");
const { REDACT_CONFIG, truncateIp } = await import("./lib/logging");
const { routeMetaOf } = await import("./lib/route-meta");
const { isStaffAudited } = await import("./lib/staff-audit");
const { postJsonWebhook, webhookFailureCount } = await import("./lib/webhook");
const { onOrderPaid, registerPolarFulfilment } = await import(
	"@hype/auth/lib/polar-hooks"
);
const { orderPayloadOf } = await import("@hype/auth/lib/polar-testing");
const { reportPolarFailure } = await import("./services/commerce/polar");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

type Event = Record<string, unknown> & {
	error?: Record<string, unknown>;
	path?: string;
	requestId?: string;
};
const events: Event[] = [];
// The app's logger config, plus a drain that captures every wide event.
initLogger({
	drain: (ctx) => {
		events.push(ctx.event as Event);
	},
	env: { service: "hype-server" },
	redact: REDACT_CONFIG,
	silent: true,
});

const REQUEST_ID_SHAPE = /^[\w-]{8,}$/;
const GENERIC_TOPIC_ENTRY = /POST \/api\/support\/admin\/help\/categories/;
const SPECIFIC_STOCK_ENTRY = /set key stock: priceCents/;

const settle = () => new Promise((r) => setTimeout(r, 20));

async function eventFor(requestId: string): Promise<Event> {
	for (let i = 0; i < 50; i += 1) {
		const found = events.find((e) => e.requestId === requestId);
		if (found) {
			return found;
		}
		// biome-ignore lint/performance/noAwaitInLoops: polling for the drain
		await settle();
	}
	throw new Error(`no wide event for ${requestId}`);
}

interface TestUser {
	cookie: string;
	id: string;
	steamId: string;
}

let seq = 0;
async function makeUser(role: string): Promise<TestUser> {
	seq += 1;
	const steamId = String(76_561_198_100_000_000n + BigInt(seq));
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `${role}-${seq}`,
			role,
		},
		{ method: "admin" }
	);
	await ProfileModel.create({
		name: `${role}-${seq}`,
		steamId,
		userId: new mongoose.Types.ObjectId(user.id),
	});
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		id: user.id,
		steamId,
	};
}

const call = (
	method: string,
	path: string,
	{
		body,
		headers: extra = {},
		user,
	}: { body?: unknown; headers?: Record<string, string>; user?: TestUser } = {}
) => {
	const headers: Record<string, string> = { origin: ORIGIN, ...extra };
	if (user) {
		headers.cookie = user.cookie;
	}
	if (body !== undefined) {
		headers["content-type"] = "application/json";
	}
	if (method !== "GET" && !("idempotency-key" in headers)) {
		// Staff mutations require one (routes/admin/staff-mutations.test.ts).
		headers["idempotency-key"] = crypto.randomUUID();
	}
	return app.request(path, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers,
		method,
	});
};

let member: TestUser;
let admin: TestUser;
let root: TestUser;

beforeAll(async () => {
	await resetTestDatabase();
	// Unique indexes (idempotency keys, profiles) must exist before the tests.
	await Promise.all([
		UserModel.init(),
		ProfileModel.init(),
		ServerLogModel.init(),
		IdempotencyRecordModel.init(),
	]);
	member = await makeUser("user");
	admin = await makeUser("admin");
	root = await makeUser("root");
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("request id correlation", () => {
	test("every response carries an id; a valid client id is kept", async () => {
		const fresh = await call("GET", "/api/client-versions");
		expect(fresh.headers.get("x-request-id")).toMatch(REQUEST_ID_SHAPE);

		const kept = await call("GET", "/api/client-versions", {
			headers: { "x-request-id": "native-0123456789" },
		});
		expect(kept.headers.get("x-request-id")).toBe("native-0123456789");
		expect((await eventFor("native-0123456789")).path).toBe(
			"/api/client-versions"
		);
	});

	test("a malformed or oversized client id is replaced and kept aside", async () => {
		const res = await call("GET", "/api/client-versions", {
			headers: { "x-request-id": `bad id ${"x".repeat(300)}` },
		});
		const id = res.headers.get("x-request-id") ?? "";
		expect(id).toMatch(REQUEST_ID_SHAPE);
		expect(id).not.toContain("bad id");
		const event = await eventFor(id);
		expect(String(event.clientRequestId)).toHaveLength(64);
	});

	test("error bodies (also 500-style and 404) quote the request id", async () => {
		const res = await call("GET", "/api/no-such-route", {
			headers: { "x-request-id": "ticket-quote-0001" },
		});
		expect(res.status).toBe(404);
		const body = (await res.json()) as { error: { requestId?: string } };
		expect(body.error.requestId).toBe("ticket-quote-0001");
		expect(res.headers.get("content-length")).not.toBe("0");
	});

	test("expected 4xx events carry the error message (not 'Unknown error')", async () => {
		const res = await call("GET", "/api/core/push-tokens", {
			headers: { "x-request-id": "anon-401-000001" },
		});
		expect(res.status).toBe(401);
		const event = await eventFor("anon-401-000001");
		expect(event.error).toMatchObject({
			code: "UNAUTHORIZED",
			message: "Sign in required",
			status: 401,
		});
	});
});

describe("wide event context", () => {
	test("route pattern, client build and user role; no session IP or user agent", async () => {
		const res = await call(
			"GET",
			`/api/forum/threads/${new mongoose.Types.ObjectId()}`,
			{
				headers: {
					"user-agent": "HypeNative/1.2.3",
					"x-hype-client": "native/1.2.3",
					"x-request-id": "ctx-route-000001",
				},
				user: member,
			}
		);
		expect(res.status).toBe(404);
		const event = await eventFor("ctx-route-000001");
		expect(event.route).toBe("/api/forum/threads/:id");
		expect(event.client).toEqual({ app: "native", version: "1.2.3" });
		expect(event.user).toEqual({ id: member.id, role: "user" });
		expect(event.session).toBeUndefined();
	});

	test("staff grant: economy fields, idempotency replay flag and one staff log entry", async () => {
		const target = await makeUser("user");
		const grantKey = crypto.randomUUID();
		const send = (requestId: string) =>
			call("POST", "/api/commerce/admin/gems", {
				body: { amount: 250, steamId: target.steamId },
				headers: {
					"idempotency-key": grantKey,
					"x-request-id": requestId,
				},
				user: root,
			});
		expect((await send("grant-first-0001")).status).toBe(200);
		const first = await eventFor("grant-first-0001");
		expect(first.idempotency).toEqual({ keyed: true, replayed: false });
		expect(first.economy).toEqual([
			expect.objectContaining({
				action: "exchange.buy",
				amount: 250,
				currency: "gems",
				refType: "ExchangeOrder",
				target: { userId: target.id },
			}),
		]);
		expect(first.staff).toMatchObject({ generic: false });

		expect((await send("grant-replay-0001")).status).toBe(200);
		const replay = await eventFor("grant-replay-0001");
		expect(replay.idempotency).toEqual({ keyed: true, replayed: true });
		expect(replay.economy).toBeUndefined();

		const rows = await ServerLogModel.find({ actorId: root.id }).lean();
		const grants = rows.filter((r) => r.message.includes("added 250 gems"));
		expect(grants).toHaveLength(1);
		// Neither the grant nor its replay added a generic entry.
		expect(rows.filter((r) => r.message.includes("POST /api"))).toEqual([]);
		expect(grants[0]?.message).toContain(`"${target.steamId}"`);
	});
});

describe("production redaction", () => {
	test("IPv6, query-string credentials, IPv4 and emails are masked", async () => {
		log.info({
			action: "redaction.probe",
			ipv4: "203.0.113.77",
			mail: "steam@example.com",
			probe: {
				apiUrl: "https://x/?key=ABCDEF123456&page=2",
				bounce:
					"/login?callbackURL=%2Fapi%2Fauth%2Fcallback%2Fdiscord%3Fcode%3DdiscordCode123%26state%3DstateValue456",
				ipv6: "2001:db8:85a3::8a2e:370:7334",
				mapped: "::ffff:198.51.100.4",
				tradeUrl:
					"https://steamcommunity.com/tradeoffer/new/?partner=1&token=e2eDemo",
			},
			time: "2026-10-25T02:21:19.000Z",
		});
		await settle();
		const event = events.findLast((e) => e.action === "redaction.probe");
		const text = JSON.stringify(event);
		const secrets =
			"8a2e:370:7334 ABCDEF123456 discordCode123 e2eDemo stateValue456 203.0.113.77 steam@example.com 198.51.100.4";
		for (const secret of secrets.split(" ")) {
			expect(text).not.toContain(secret);
		}
		expect(text).toContain("2001:db8:85a3::/48");
		expect(text).toContain("key=[REDACTED]&page=2");
		expect(text).toContain("%3Fcode%3D[REDACTED]%26state%3D[REDACTED]");
		expect(text).toContain("2026-10-25T02:21:19.000Z");
	});

	test("truncateIp keeps /24 and /48 prefixes", () => {
		expect(truncateIp("203.0.113.77")).toBe("203.0.113.0/24");
		expect(truncateIp("2001:db8:85a3::8a2e:370:7334")).toBe(
			"2001:db8:85a3::/48"
		);
		expect(truncateIp("::1")).toBe("0:0:0::/48");
	});
});

describe("staff audit trail", () => {
	test("a staff mutation without its own entry gets a generic one", async () => {
		const res = await call("POST", "/api/support/admin/help/categories", {
			body: { name: "Audit topic" },
			user: admin,
		});
		expect(res.status).toBe(201);
		const row = await ServerLogModel.findOne({
			actorId: admin.id,
			message: GENERIC_TOPIC_ENTRY,
		}).lean();
		expect(row?.message).toContain(`<${admin.steamId}>`);
	});

	test("value routes write their own entry (stock: old → new), not the generic one", async () => {
		const res = await call("PUT", "/api/commerce/admin/stock", {
			body: { priceCents: 199, type: "key" },
			user: admin,
		});
		expect(res.status).toBe(200);
		const rows = await ServerLogModel.find({ actorId: admin.id }).lean();
		expect(rows.some((r) => SPECIFIC_STOCK_ENTRY.test(r.message))).toBe(true);
		expect(
			rows.some((r) => r.message.includes("PUT /api/commerce/admin/stock"))
		).toBe(false);
	});

	test("denied and failed staff requests are not logged", async () => {
		const before = await ServerLogModel.countDocuments({});
		expect(
			(
				await call("PUT", "/api/commerce/admin/stock", {
					body: { type: "key" },
					user: member,
				})
			).status
		).toBe(403);
		expect(
			(
				await call("PUT", "/api/commerce/admin/stock", {
					body: { type: "nope" },
					user: admin,
				})
			).status
		).toBe(400);
		expect(await ServerLogModel.countDocuments({})).toBe(before);
	});

	test("game server registration and token rotation are attributed", async () => {
		const res = await call("POST", "/api/servers/admin/registry", {
			body: { address: "10.0.0.1:27015", region: GAME_SERVER_REGIONS[0] },
			headers: { "idempotency-key": crypto.randomUUID() },
			user: admin,
		});
		expect(res.status).toBe(201);
		const { server } = (await res.json()) as { server: { _id: string } };
		expect(
			(
				await call("POST", `/api/servers/admin/registry/${server._id}/token`, {
					headers: { "idempotency-key": crypto.randomUUID() },
					user: admin,
				})
			).status
		).toBe(200);
		const messages = (
			await ServerLogModel.find({ actorId: admin.id }).lean()
		).map((r) => r.message);
		expect(messages.some((m) => m.includes("registered game server"))).toBe(
			true
		);
		expect(
			messages.some((m) =>
				m.includes(`rotated the plugin token of game server ${server._id}`)
			)
		).toBe(true);
	});

	test("forum moderation stores the moderator and logs it", async () => {
		const thread = await ForumThreadModel.create({
			authorId: new mongoose.Types.ObjectId(member.id),
			steamId: member.steamId,
			title: "Locked soon",
		});
		const res = await call(
			"PATCH",
			`/api/forum/threads/${thread._id}/moderation`,
			{ body: { locked: true }, user: admin }
		);
		expect(res.status).toBe(200);
		const after = await ForumThreadModel.findById(thread._id).lean();
		expect(String(after?.moderatedById)).toBe(admin.id);
		expect(
			await ServerLogModel.exists({
				actorId: admin.id,
				message: new RegExp(`moderated forum thread ${thread._id}`),
			})
		).toBeTruthy();
	});

	test("every staff mutation route runs through the audit trail", () => {
		const MUTATING = new Set(["DELETE", "PATCH", "POST", "PUT"]);
		const prefixes: { audited: boolean; prefix: string; staff: boolean }[] = [];
		const chains = new Map<string, { audited: boolean; staff: boolean }>();
		for (const route of app.routes) {
			if (!route.path.startsWith("/api/")) {
				continue;
			}
			const meta = routeMetaOf(route.handler);
			const staff =
				meta?.kind === "auth" &&
				["mod", "admin", "root"].some((r) => r === meta.role) &&
				hasRole(meta.role, "mod");
			const audited = isStaffAudited(route.handler);
			if (route.path.endsWith("/*")) {
				if (staff || audited) {
					prefixes.push({ audited, prefix: route.path.slice(0, -2), staff });
				}
				continue;
			}
			if (!MUTATING.has(route.method)) {
				continue;
			}
			const key = `${route.method} ${route.path}`;
			const chain = chains.get(key) ?? { audited: false, staff: false };
			chain.audited ||= audited;
			chain.staff ||= staff;
			chains.set(key, chain);
		}
		const unaudited: string[] = [];
		for (const [key, chain] of chains) {
			const path = key.slice(key.indexOf(" ") + 1);
			const covering = prefixes.filter(
				(p) => path === p.prefix || path.startsWith(`${p.prefix}/`)
			);
			const staff = chain.staff || covering.some((p) => p.staff);
			const audited = chain.audited || covering.some((p) => p.audited);
			if (staff && !audited) {
				unaudited.push(key);
			}
		}
		expect(chains.size).toBeGreaterThan(100);
		expect(unaudited).toEqual([]);
	});
});

describe("failure events", () => {
	test("a failed webhook post is logged once with its target and status", async () => {
		const fakeFetch = (() =>
			Promise.resolve(
				new Response("nope", { status: 500 })
			)) as unknown as typeof fetch;
		const ok = await postJsonWebhook(
			"test.hook",
			"https://discord.com/api/webhooks/1/secret-part",
			{ content: "x" },
			{ fetchImpl: fakeFetch }
		);
		expect(ok).toBe(false);
		expect(webhookFailureCount("test.hook")).toBe(1);
		await settle();
		const event = events.findLast((e) => e.action === "webhook.failed");
		expect(event?.webhook).toEqual({
			failures: 1,
			status: 500,
			target: "test.hook",
		});
		expect(JSON.stringify(event)).not.toContain("secret-part");
	});

	test("a failed Polar fulfilment is an error event with the order id and stack", async () => {
		const reported: unknown[] = [];
		registerPolarFulfilment({
			onFailure: (failure, error) => {
				reported.push(failure);
				reportPolarFailure(failure, error);
			},
			orderPaid: () => Promise.reject(new Error("grant failed")),
			orderRefunded: () => Promise.resolve(),
			subscriptionChanged: () => Promise.resolve(),
		});
		await expect(
			onOrderPaid({
				data: orderPayloadOf("ord_123"),
			} as unknown as Parameters<typeof onOrderPaid>[0])
		).rejects.toThrow("grant failed");
		expect(reported).toEqual([{ event: "order.paid", id: "ord_123" }]);
		await settle();
		const event = events.findLast(
			(e) => e.action === "polar.fulfilment_failed"
		);
		expect(event?.level).toBe("error");
		expect(event?.polar).toEqual({ event: "order.paid", id: "ord_123" });
		expect(JSON.stringify(event?.error)).toContain("grant failed");
	});
});

describe("client error intake", () => {
	test("a boundary report becomes a warn event with the client's context", async () => {
		const res = await call("POST", "/api/core/client-errors", {
			body: {
				app: "web",
				digest: "4242",
				message: "Cannot read properties of undefined",
				requestId: "req-12345678",
				route: "/market?page=3",
			},
			headers: { "x-request-id": "client-error-0001" },
		});
		expect(res.status).toBe(204);
		const event = await eventFor("client-error-0001");
		expect(event.level).toBe("warn");
		expect(event.clientError).toMatchObject({
			app: "web",
			digest: "4242",
			requestId: "req-12345678",
			route: "/market",
		});
	});

	test("the extension popup reports without cookies from its own origin", async () => {
		const res = await app.request("/api/core/client-errors", {
			body: JSON.stringify({
				app: "extension",
				message: "popup crashed",
				version: "0.1.0",
			}),
			headers: {
				"content-type": "application/json",
				origin: "chrome-extension://abcdefghijklmnopabcdefghijklmnop",
				"x-request-id": "client-error-ext-0001",
			},
			method: "POST",
		});
		expect(res.status).toBe(204);
		const event = await eventFor("client-error-ext-0001");
		expect(event.clientError).toMatchObject({ app: "extension" });
	});

	test("a report carrying cookies still needs a trusted origin", async () => {
		const res = await app.request("/api/core/client-errors", {
			body: JSON.stringify({ app: "web", message: "x" }),
			headers: {
				"content-type": "application/json",
				cookie: member.cookie,
				origin: "https://evil.example",
			},
			method: "POST",
		});
		expect(res.status).toBe(403);
	});

	test("malformed reports are rejected", async () => {
		const res = await call("POST", "/api/core/client-errors", {
			body: { app: "toaster", message: "x" },
		});
		expect(res.status).toBe(400);
	});
});

describe("Better Auth origin check runs under NODE_ENV=test", () => {
	test("a cross-site state-changing auth POST is refused", async () => {
		const res = await app.request("/api/auth/sign-out", {
			body: "{}",
			headers: {
				"content-type": "application/json",
				cookie: member.cookie,
				origin: "https://evil.example",
			},
			method: "POST",
		});
		expect(res.status).toBe(403);
		const body = (await res.json()) as { code?: string };
		expect(body.code).toBe("INVALID_ORIGIN");
	});

	test("the same POST from the site origin is accepted", async () => {
		const user = await makeUser("user");
		const res = await call("POST", "/api/auth/sign-out", {
			body: {},
			user,
		});
		expect(res.status).toBe(200);
	});
});
