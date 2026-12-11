// Better Auth surface (/api/auth/*) probed with Better Auth's own CSRF/origin
// checks ACTIVE: Better Auth disables them when NODE_ENV=test
// (`skipOriginCheck: isTest()`), so this file runs the app as "development".
// Covers: cross-site POSTs carrying a session cookie, and redirect endpoints
// that could bounce users off-site.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.NODE_ENV = "development";
process.env.DATABASE_URL =
	process.env.AUTHZ_AUTH_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.CLIENT_IP_HEADER = "x-real-ip";

const { mongoose, SessionModel, UserModel, ProfileModel } = await import(
	"@hype/db"
);
const { createApp } = await import("../app");
const { auth } = await import("../services");
const { ENV } = await import("../env.server");
const { makeUser, mintSession } = await import("./personas");
const { sessionCookie } = await import("../testing/session-users");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const env = { auth, origin: ORIGIN, secret: ENV.BETTER_AUTH_SECRET };
let userId = "";

async function freshCookie() {
	return sessionCookie(await mintSession(env, userId), env.secret);
}

/** Better Auth endpoints (`auth.api`), served under /api/auth by the app. */
function authEndpoints() {
	return Object.values(auth.api as Record<string, unknown>).flatMap((fn) => {
		const e = fn as {
			options?: { method?: string | string[] };
			path?: string;
		} | null;
		if (!e?.path) {
			return [];
		}
		const methods = Array.isArray(e.options?.method)
			? e.options.method
			: [e.options?.method ?? "GET"];
		return methods
			.filter((m) => m === "GET" || m === "POST")
			.map((method) => ({
				method,
				path: `/api/auth${e.path?.replace(/:(?:\w+)/gu, "x")}`,
			}));
	});
}

const EXTERNAL_RE = /^(?:https?:)?\/\//iu;

const external = (location: string | null) =>
	Boolean(
		location && EXTERNAL_RE.test(location) && !location.startsWith(ORIGIN)
	);

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all(
		[UserModel, SessionModel, ProfileModel].map((m) => m.init())
	);
	userId = (await makeUser(env, "user", "authz-auth")).id;
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("Better Auth cross-site mutations", () => {
	test("POSTs with a session cookie and a foreign Origin are refused", async () => {
		const accepted: string[] = [];
		for (const ep of authEndpoints()) {
			// OAuth callbacks are cross-site by design (state-bound), webhooks are signed.
			if (
				ep.method !== "POST" ||
				ep.path.startsWith("/api/auth/callback/") ||
				ep.path.includes("/polar/webhooks")
			) {
				continue;
			}
			// biome-ignore lint/performance/noAwaitInLoops: probes run sequentially (session refresh, rate limits, ordering)
			const res = await app.request(ep.path, {
				body: "{}",
				headers: {
					"content-type": "application/json",
					cookie: await freshCookie(),
					origin: "https://evil.example",
				},
				method: "POST",
				redirect: "manual",
			});
			if (res.status < 400) {
				accepted.push(`${ep.method} ${ep.path} → ${res.status}`);
			}
		}
		expect(accepted).toEqual([]);
	}, 120_000);
});

describe("redirects", () => {
	test("authz-expo-proxy-open-redirect: the expo authorization proxy is blocked", async () => {
		for (const path of [
			"/api/auth/expo-authorization-proxy",
			"/api/auth/expo-authorization-proxy/",
		]) {
			for (const method of ["GET", "POST"]) {
				// biome-ignore lint/performance/noAwaitInLoops: probes run sequentially
				const res = await app.request(
					`${path}?authorizationURL=https%3A%2F%2Fevil.example%2Fphish&oauthState=attacker-state`,
					{ method, redirect: "manual" }
				);
				expect(res.status).toBe(404);
				expect(res.headers.get("location")).toBeNull();
				expect(res.headers.get("set-cookie")).toBeNull();
			}
		}
	});

	test("steam sign-in and polar success refuse foreign targets", async () => {
		for (const url of [
			"/api/auth/steam/sign-in?callbackURL=https://evil.example/",
			"/api/auth/steam/sign-in?callbackURL=//evil.example/",
			"/polar/success?returnUrl=https://evil.example/",
			"/polar/success?returnUrl=javascript:alert(1)",
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: probes run sequentially (session refresh, rate limits, ordering)
			const res = await app.request(url, { redirect: "manual" });
			expect(external(res.headers.get("location"))).toBe(false);
		}
	});
});
