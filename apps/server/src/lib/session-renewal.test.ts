// A visit renews the sign-in: the expiry in the database and the cookie move
// together, and a request that cannot pass a cookie on renews nothing.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { PAGE_RENDER_HEADER } from "@hype/contracts/client";

import { clearTestDatabase, resetTestDatabase } from "../testing/db";
import { loadTestApp } from "../testing/test-app";

const { app, authEnv } = await loadTestApp();
const { mongoose, SessionModel } = await import("@hype/db");
const { makeUser, mintSession } = await import("../authz/personas");
const { sessionCookie } = await import("../testing/session-users");
const { canTakeCookie } = await import("./session-renewal");

const DAY = 86_400_000;
const WEEK_SECONDS = (7 * DAY) / 1000;

let playerId = "";

beforeAll(async () => {
	await resetTestDatabase();
	playerId = (await makeUser(authEnv, "user", "renewal")).id;
}, 120_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

/** One request of a session that ends in `days`; its new cookie and expiry. */
async function visit(
	days: number,
	extra: Record<string, string> = {},
	scoped = false
) {
	const token = await mintSession(authEnv, playerId, scoped);
	const before = new Date(Date.now() + days * DAY);
	await SessionModel.updateOne({ token }, { $set: { expiresAt: before } });
	const res = await app.request("/api/core/me", {
		headers: { cookie: sessionCookie(token, authEnv.secret), ...extra },
	});
	expect(res.status).toBe(200);
	const row = await SessionModel.findOne({ token }).lean<{
		expiresAt: Date;
	}>();
	return {
		cookie: res.headers
			.getSetCookie()
			.find((line) => line.includes("session_token=")),
		moved: (row?.expiresAt.getTime() ?? 0) - before.getTime(),
		token,
	};
}

describe("a visit renews the sign-in", () => {
	test("the browser gets the same session for another 7 days", async () => {
		const { cookie, moved, token } = await visit(3);
		expect(cookie).toContain(encodeURIComponent(token));
		expect(cookie).toContain(`Max-Age=${WEEK_SECONDS}`);
		expect(moved).toBeGreaterThan(3 * DAY);
	});

	test("a session renewed today is left alone", async () => {
		const { cookie, moved } = await visit(6.5);
		expect(cookie).toBeUndefined();
		expect(moved).toBe(0);
	});

	test("a page's server read leaves the renewal to the browser", async () => {
		const { cookie, moved } = await visit(3, { [PAGE_RENDER_HEADER]: "1" });
		expect(cookie).toBeUndefined();
		expect(moved).toBe(0);
	});

	test("the phone app renews on its own sign-in calls", async () => {
		const { cookie, moved } = await visit(3, { "expo-origin": "hype://" });
		expect(cookie).toBeUndefined();
		expect(moved).toBe(0);
	});

	test("an in-game session is never extended", async () => {
		const { cookie, moved } = await visit(0.05, {}, true);
		expect(cookie).toBeUndefined();
		expect(moved).toBe(0);
	});
});

test("an answer that shared caches may store carries no cookie", () => {
	const answer = (value: string) => new Headers({ "Cache-Control": value });
	const request = new Headers();
	expect(canTakeCookie(request, answer("public, max-age=60"))).toBe(false);
	expect(canTakeCookie(request, answer("private, max-age=60"))).toBe(true);
	expect(canTakeCookie(request, new Headers())).toBe(true);
});
