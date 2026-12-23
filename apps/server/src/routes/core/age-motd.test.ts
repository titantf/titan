// The limited in-game session (scope `game-motd`, #481) and the age answer:
// it may confirm 16+ and read who is signed in (`GET /api/core/viewer`), but
// every other answer ("under 16", "under 18", "18 or older") needs the full
// Steam sign-in, so it is refused and changes nothing. A full session answers
// as before.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { setAgeChecksForTests } from "../../lib/age-checks";
import { clearTestDatabase, resetTestDatabase } from "../../testing/db";
import {
	type SessionUser,
	sessionCookie,
	sessionUserFactory,
} from "../../testing/session-users";
import { loadTestApp } from "../../testing/test-app";

const { app, authEnv } = await loadTestApp();
const { mongoose, SessionModel, UserModel } = await import("@hype/db");

const makeUser = sessionUserFactory(authEnv, {
	steamIdBase: 76_561_198_481_000_000n,
});

beforeAll(async () => {
	setAgeChecksForTests(true);
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	setAgeChecksForTests(false);
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

/** A limited in-game session of `userId`, as the MOTD landing makes it. */
async function limitedCookie(userId: string): Promise<string> {
	const ctx = await authEnv.auth.$context;
	const session = await ctx.internalAdapter.createSession(
		userId,
		true,
		{
			expiresAt: new Date(Date.now() + 2 * 3600 * 1000),
			scope: "game-motd",
		},
		true
	);
	return sessionCookie(session.token, authEnv.secret);
}

function call(
	cookie: string,
	method: "GET" | "POST",
	path: string,
	body?: unknown
): Promise<Response> {
	const headers: Record<string, string> = { cookie, origin: authEnv.origin };
	if (method === "POST") {
		headers["content-type"] = "application/json";
	}
	return Promise.resolve(
		app.request(path, {
			body: method === "POST" ? JSON.stringify(body ?? {}) : undefined,
			headers,
			method,
		})
	);
}

const answer = (cookie: string, value: string) =>
	call(cookie, "POST", "/api/core/age", { answer: value });

interface ViewerBody {
	user?: { id?: string; role?: string };
}

interface AgeRow {
	adultConfirmedAt?: Date | null;
	ageBracket?: string | null;
	ageConfirmedAt?: Date | null;
	ageRestrictedAt?: Date | null;
}

const ageRow = (user: SessionUser) =>
	UserModel.findById(user.id).lean<AgeRow>();

const sessionCount = (user: SessionUser) =>
	SessionModel.countDocuments({ userId: user.id });

describe("age answer from a limited in-game session", () => {
	test("under 16 is refused with a typed error and nothing is set or deleted", async () => {
		const user = await makeUser("user");
		const limited = await limitedCookie(user.id);
		expect(await sessionCount(user)).toBe(2);

		const res = await answer(limited, "under16");
		expect(res.status).toBe(403);
		const body = (await res.json()) as {
			error?: { code?: string; message?: string };
		};
		expect(body.error?.code).toBe("AGE_ANSWER_NEEDS_FULL_SIGN_IN");
		expect(body.error?.message).toContain("Sign in with Steam");

		const row = await ageRow(user);
		expect(row?.ageBracket ?? null).toBeNull();
		expect(row?.ageRestrictedAt ?? null).toBeNull();
		expect(await sessionCount(user)).toBe(2);
		// Both sessions still work.
		expect((await call(limited, "GET", "/api/core/me")).status).toBe(200);
		expect((await call(user.cookie, "GET", "/api/core/me")).status).toBe(200);
	});

	for (const value of ["under18", "18plus"]) {
		test(`${value} is refused the same way and nothing is set or deleted`, async () => {
			const user = await makeUser("user");
			const limited = await limitedCookie(user.id);
			expect((await answer(limited, "16plus")).status).toBe(200);

			const res = await answer(limited, value);
			expect(res.status).toBe(403);
			const body = (await res.json()) as { error?: { code?: string } };
			expect(body.error?.code).toBe("AGE_ANSWER_NEEDS_FULL_SIGN_IN");

			const row = await ageRow(user);
			expect(row?.ageBracket).toBe("16plus");
			expect(row?.adultConfirmedAt ?? null).toBeNull();
			expect(row?.ageRestrictedAt ?? null).toBeNull();
			expect(await sessionCount(user)).toBe(2);
		});
	}

	test("16 or older is saved and keeps the sessions", async () => {
		const user = await makeUser("user");
		const limited = await limitedCookie(user.id);

		const res = await answer(limited, "16plus");
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({
			age: { bracket: "16plus" },
			signedOut: false,
		});
		const row = await ageRow(user);
		expect(row?.ageBracket).toBe("16plus");
		expect(row?.ageConfirmedAt).toBeInstanceOf(Date);
		expect(row?.ageRestrictedAt ?? null).toBeNull();
		expect(await sessionCount(user)).toBe(2);
	});

	test("a full session still answers under 16: flagged and signed out everywhere", async () => {
		const user = await makeUser("user");
		await limitedCookie(user.id);

		const res = await answer(user.cookie, "under16");
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({
			age: { bracket: "under16" },
			signedOut: true,
		});
		const row = await ageRow(user);
		expect(row?.ageBracket).toBe("under16");
		expect(row?.ageRestrictedAt).toBeInstanceOf(Date);
		expect(await sessionCount(user)).toBe(0);
	});
});

describe("GET /api/core/viewer from a limited in-game session", () => {
	test("answers 200 with the player, role user even for staff", async () => {
		const admin = await makeUser("admin");
		const limited = await limitedCookie(admin.id);

		const res = await call(limited, "GET", "/api/core/viewer");
		expect(res.status).toBe(200);
		const body = (await res.json()) as ViewerBody | null;
		expect(body?.user?.id).toBe(admin.id);
		expect(body?.user?.role).toBe("user");
		// Still limited elsewhere.
		const account = await call(limited, "GET", "/api/core/account");
		expect(account.status).toBe(403);
	});
});
