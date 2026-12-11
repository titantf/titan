// Game API token checks (findings contract-auth-throttle-collateral and
// contract-token-revocation-grace):
//   - the failed-token throttle (30 failed lookups per IP and minute) keeps
//     answering 429 to unknown tokens without a lookup, but never to a valid
//     token from the same IP (a hostile co-tenant, or every caller behind a
//     misconfigured proxy sharing one IP);
//   - an admin token rotation keeps the old token for the grace window, and
//     `revoke: true` cuts it off at once.
import { beforeEach, describe, expect, test } from "bun:test";
import { createHmac, randomUUID } from "node:crypto";

import { UserModel } from "@hype/db";

process.env.CLIENT_IP_HEADER = "x-real-ip";

const { clearGameDb, setupGameTests } = await import(
	"../../services/game/testing/setup"
);
const { createSimServer } = await import("../../services/game/testing/sim");

const app = await setupGameTests();
const { ENV } = await import("../../env.server");
const { auth } = await import("../../services");
const { resetGameAuthThrottle } = await import("./auth");

const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const unknownToken = () =>
	`gs_${randomUUID().replaceAll("-", "")}${"x".repeat(12)}`;

function ping(token: string, ip: string) {
	return app.request("/api/game/v1/ping", {
		headers: { authorization: `Bearer ${token}`, "x-real-ip": ip },
	});
}

/** 30 failed lookups (the per-minute threshold) from `ip`; their statuses. */
async function failFrom(ip: string): Promise<number[]> {
	const statuses: number[] = [];
	for (const _ of Array.from({ length: 30 })) {
		// biome-ignore lint/performance/noAwaitInLoops: the throttle counts sequential failures
		statuses.push((await ping(unknownToken(), ip)).status);
	}
	return statuses;
}

async function adminCookie(): Promise<string> {
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${randomUUID()}@steam.invalid`,
			emailVerified: false,
			name: "throttle admin",
			role: "admin",
		},
		{ method: "admin" }
	);
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`;
}

beforeEach(async () => {
	await clearGameDb();
	await UserModel.init();
	resetGameAuthThrottle();
});

describe("contract-auth-throttle-collateral: failed-token throttle", () => {
	test("bad tokens from an IP throttle unknown tokens only, never a valid one", async () => {
		const sim = await createSimServer(app);
		const ip = "10.61.0.1";
		expect(await failFrom(ip)).toEqual(Array.from({ length: 30 }, () => 401));
		// The 31st unknown token from that IP is refused before any lookup.
		expect((await ping(unknownToken(), ip)).status).toBe(429);
		// The valid server behind the same IP keeps working.
		expect((await ping(sim.token, ip)).status).toBe(200);
		expect((await ping(sim.token, ip)).status).toBe(200);
		expect((await ping(unknownToken(), ip)).status).toBe(429);
		// Other IPs are not affected at all.
		expect((await ping(unknownToken(), "10.61.0.2")).status).toBe(401);
	});

	test("a server registered while the IP was failing is not locked out (fresh snapshot)", async () => {
		const ip = "10.61.1.1";
		await failFrom(ip);
		const sim = await createSimServer(app);
		expect((await ping(sim.token, ip)).status).toBe(200);
		expect((await ping(unknownToken(), ip)).status).toBe(429);
	});

	test("a revoked token from a throttled IP still fails the full lookup", async () => {
		const sim = await createSimServer(app);
		const ip = "10.61.2.1";
		await failFrom(ip);
		expect((await ping(sim.token, ip)).status).toBe(200);
		const { rotateServerToken } = await import("../../services/servers/game");
		await rotateServerToken(sim.serverId, 0);
		// Still in the (≤ 10 s old) snapshot, so it reaches the lookup: 401.
		expect((await ping(sim.token, ip)).status).toBe(401);
	});
});

describe("contract-token-revocation-grace: admin token rotation", () => {
	async function rotate(serverId: string, body?: unknown) {
		return app.request(`/api/servers/admin/registry/${serverId}/token`, {
			body: body === undefined ? undefined : JSON.stringify(body),
			headers: {
				cookie: await adminCookie(),
				"idempotency-key": randomUUID(),
				origin: ORIGIN,
				...(body === undefined ? {} : { "content-type": "application/json" }),
			},
			method: "POST",
		});
	}

	test("a plain rotation keeps the old token for the grace window", async () => {
		const sim = await createSimServer(app);
		const res = await rotate(sim.serverId);
		expect(res.status).toBe(200);
		const { token } = (await res.json()) as { token: string };
		expect((await ping(sim.token, "10.62.0.1")).status).toBe(200);
		expect((await ping(token, "10.62.0.1")).status).toBe(200);
	});

	test("revoke: true cuts the old token off immediately", async () => {
		const sim = await createSimServer(app);
		const res = await rotate(sim.serverId, { revoke: true });
		expect(res.status).toBe(200);
		const { token } = (await res.json()) as { token: string };
		expect((await ping(sim.token, "10.62.1.1")).status).toBe(401);
		expect((await ping(token, "10.62.1.1")).status).toBe(200);
	});

	test("revoke must be a boolean", async () => {
		const sim = await createSimServer(app);
		const res = await rotate(sim.serverId, { revoke: "yes" });
		expect(res.status).toBe(400);
		expect((await ping(sim.token, "10.62.2.1")).status).toBe(200);
	});
});
