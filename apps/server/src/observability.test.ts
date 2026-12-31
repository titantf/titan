// Observability of the HTTP layer: request id correlation, wide event context
// (route, client, user role, idempotency, economy), PII redaction, and webhook
// and Polar failure events. Staff audit trail: observability-staff.test.ts.
// Client errors and the origin check: observability-client.test.ts.
import { describe, expect, test } from "bun:test";

import {
	call,
	eventFor,
	events,
	makeUser,
	member,
	registerObservabilitySuite,
	root,
	settle,
} from "./observability.fixtures";

const { mongoose, ServerLogModel } = await import("@hype/db");
const { log } = await import("evlog");
const { truncateIp } = await import("./lib/logging");
const { postJsonWebhook, webhookFailureCount } = await import("./lib/webhook");
const { onOrderPaid, registerPolarFulfilment } = await import(
	"@hype/auth/lib/polar-hooks"
);
const { orderPayloadOf } = await import("@hype/auth/lib/polar-testing");
const { reportPolarFailure } = await import("./services/commerce/polar");

const REQUEST_ID_SHAPE = /^[\w-]{8,}$/;

registerObservabilitySuite();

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

	test("a sign-in request has a route name, a path that isn't there has none", async () => {
		await call("GET", "/api/auth/get-session", {
			headers: { "x-request-id": "ctx-auth-0000001" },
		});
		await call("GET", "/api/no-such-route", {
			headers: { "x-request-id": "ctx-none-0000001" },
		});
		expect((await eventFor("ctx-auth-0000001")).route).toBe("/api/auth/*");
		expect((await eventFor("ctx-none-0000001")).route).toBeUndefined();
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
				action: "exchange.staff-gems",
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
