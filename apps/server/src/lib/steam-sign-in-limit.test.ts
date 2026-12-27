// Too many Steam sign-ins from one address end on /login with a text, not on
// raw JSON. The app under test with Better Auth's own limiter behind it: the
// server's instance has it only in production.
import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";

import { steam } from "@hype/auth/plugins/steam";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";

import { clearTestDatabase, resetTestDatabase } from "../testing/db";
import { loadTestApp } from "../testing/test-app";

const { app, authEnv } = await loadTestApp({ CLIENT_IP_HEADER: "x-real-ip" });
const { CLIENT_IP_HEADER } = await import("@hype/auth");
const { mongoose } = await import("@hype/db");
const { auth } = await import("../services");

const once = { max: 1, window: 60 };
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
		customRules: {
			"/sign-in/steam": once,
			"/steam/callback": once,
			"/steam/sign-in": once,
		},
		enabled: true,
		storage: "memory",
	},
	secret: authEnv.secret,
});
const handler = spyOn(auth, "handler").mockImplementation((request) =>
	limited.handler(request)
);

beforeAll(async () => {
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	handler.mockRestore();
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

/** The second request in a row from `ip`: one more than the limit allows. */
async function second(ip: string, path: string, method = "GET") {
	const ask = () =>
		app.request(`${authEnv.origin}/api/auth${path}`, {
			body: method === "GET" ? undefined : JSON.stringify({}),
			headers: {
				"content-type": "application/json",
				origin: authEnv.origin,
				"x-real-ip": ip,
			},
			method,
			redirect: "manual",
		});
	const first = await ask();
	expect(first.status).not.toBe(429);
	expect(first.headers.get("location") ?? "").not.toContain("too_many");
	return await ask();
}

test("the sign-in link ends on /login and keeps the way back", async () => {
	const res = await second("10.71.0.1", "/steam/sign-in?callbackURL=/plus");
	expect(res.status).toBe(302);
	expect(res.headers.get("location")).toBe(
		"/login?error=too_many_sign_ins&callbackURL=%2Fplus"
	);
});

test("an address on another site is dropped", async () => {
	const res = await second(
		"10.71.0.2",
		"/steam/sign-in?callbackURL=https://example.com/x"
	);
	expect(res.headers.get("location")).toBe("/login?error=too_many_sign_ins");
});

test("the return from Steam ends on /login too", async () => {
	const res = await second("10.71.0.3", "/steam/callback?state=x");
	expect(res.status).toBe(302);
	expect(res.headers.get("location")).toBe("/login?error=too_many_sign_ins");
});

test("the call made by code still gets the 429", async () => {
	const res = await second("10.71.0.4", "/sign-in/steam", "POST");
	expect(res.status).toBe(429);
});
