// Every "too many requests" says when to try again: Better Auth's refusals and
// the RATE_LIMITED errors that do not know their own wait.
import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";

import { steam } from "@hype/auth/plugins/steam";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { Hono } from "hono";

import { clearTestDatabase, resetTestDatabase } from "../testing/db";
import { loadTestApp } from "../testing/test-app";

const { app, authEnv } = await loadTestApp({ CLIENT_IP_HEADER: "x-real-ip" });
const { CLIENT_IP_HEADER } = await import("@hype/auth");
const { mongoose } = await import("@hype/db");
const { auth } = await import("../services");
const { authRateLimitStorage } = await import("./auth-rate-limit");
const { onError, rateLimit, tooManyRequests } = await import("./http");
type AppEnv = import("./http").AppEnv;

beforeAll(async () => {
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

test("a refused sign-in says when to try again", async () => {
	const limited = betterAuth({
		advanced: { ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] } },
		baseURL: authEnv.origin,
		database: memoryAdapter({
			account: [],
			session: [],
			user: [],
			verification: [],
		}),
		plugins: [steam()],
		rateLimit: {
			customRules: { "/sign-in/steam": { max: 1, window: 60 } },
			enabled: true,
			storage: "memory",
		},
		secret: authEnv.secret,
	});
	const handler = spyOn(auth, "handler").mockImplementation((request) =>
		limited.handler(request)
	);
	try {
		const ask = () =>
			app.request(`${authEnv.origin}/api/auth/sign-in/steam`, {
				body: "{}",
				headers: {
					"content-type": "application/json",
					origin: authEnv.origin,
					"x-real-ip": "10.72.0.1",
				},
				method: "POST",
			});
		await ask();
		const refused = await ask();
		expect(refused.status).toBe(429);
		const wait = Number(refused.headers.get("retry-after"));
		expect(wait).toBeGreaterThan(0);
		expect(wait).toBeLessThanOrEqual(60);
	} finally {
		handler.mockRestore();
	}
});

test("the server's sign-in limits end on time", () => {
	const { rateLimit: limits } = auth.options as {
		rateLimit?: { customStorage?: unknown };
	};
	expect(limits?.customStorage).toBe(authRateLimitStorage);
});

test("a refusal without a wait of its own names one, a limiter's stays", async () => {
	const probe = new Hono<AppEnv>();
	probe.onError(onError);
	probe.get("/full", () => {
		throw tooManyRequests();
	});
	probe.get("/hourly", () => {
		throw tooManyRequests("Try again in an hour.", Date.now() + 3_600_000);
	});
	probe.get("/over", () => {
		throw tooManyRequests("Try again.", Date.now() - 5000);
	});
	probe.get(
		"/limited",
		rateLimit({
			by: () => "retry-after-test",
			key: "test.retry-after",
			max: 1,
			store: "memory",
			windowMs: 600_000,
		}),
		(c) => c.text("ok")
	);

	const full = await probe.request("/full");
	expect(full.status).toBe(429);
	expect(full.headers.get("retry-after")).toBe("10");

	const hourly = await probe.request("/hourly");
	expect(hourly.status).toBe(429);
	const wait = Number(hourly.headers.get("retry-after"));
	expect(wait).toBeGreaterThan(3500);
	expect(wait).toBeLessThanOrEqual(3600);
	const over = await probe.request("/over");
	expect(over.headers.get("retry-after")).toBe("1");

	expect((await probe.request("/limited")).status).toBe(200);
	const limited = await probe.request("/limited");
	expect(limited.status).toBe(429);
	expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(500);
});
