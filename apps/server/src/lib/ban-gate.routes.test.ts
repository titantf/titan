// The ban lockout through the real app and Better Auth sessions (#835,
// lib/ban-gate.ts): a signed-in account with an active site ban reaches only
// itself, its ban, the appeal and sign-out; staff, bans limited to some game
// servers and the signed out are untouched; a lift gives access back to the
// same session at once.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { clearTestDatabase, resetTestDatabase } from "../testing/db";
import { sessionUserFactory } from "../testing/session-users";
import { loadTestApp } from "../testing/test-app";

const { app, authEnv } = await loadTestApp();
const { BanModel, mongoose, UserModel } = await import("@hype/db");
const { resyncBans } = await import("../services/admin/ban-lift");
const { forgetBanLockouts, isBanOpenPath } = await import("./ban-gate");

const makeUser = sessionUserFactory(authEnv, {
	steamIdBase: 76_561_198_835_000_000n,
});
const DAY = 86_400_000;

beforeAll(async () => {
	await resetTestDatabase();
	await BanModel.init();
}, 60_000);

afterAll(async () => {
	forgetBanLockouts();
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

function call(
	cookie: string | null,
	method: string,
	path: string,
	body?: unknown
): Promise<Response> {
	const headers: Record<string, string> = { origin: authEnv.origin };
	if (cookie) {
		headers.cookie = cookie;
	}
	if (method !== "GET") {
		headers["content-type"] = "application/json";
		headers["idempotency-key"] = crypto.randomUUID();
	}
	return Promise.resolve(
		app.request(path, {
			body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
			headers,
			method,
		})
	);
}

const errorCode = async (res: Response) =>
	((await res.json().catch(() => ({}))) as { error?: { code?: string } }).error
		?.code;

const banRow = (steamId: string, fields: Record<string, unknown> = {}) =>
	BanModel.create({
		permanent: true,
		reason: "Aimbot",
		steamId,
		...fields,
	});

const LOCKED = [
	["GET", "/api/core/sessions"],
	["POST", "/api/core/sessions/revoke-others"],
	["GET", "/api/inventory/chests"],
	["GET", "/api/core/notifications"],
	["GET", "/api/support/tickets"],
] as const;

async function lockedRoutes(cookie: string) {
	const open: string[] = [];
	for (const [method, path] of LOCKED) {
		// biome-ignore lint/performance/noAwaitInLoops: one request at a time
		const res = await call(cookie, method, path);
		const code = await errorCode(res);
		if (res.status !== 403 || code !== "BANNED") {
			open.push(`${method} ${path} ${res.status} ${code}`);
		}
	}
	return open;
}

describe("ban lockout", () => {
	test("a banned session reaches only itself, its ban and the appeal", async () => {
		const player = await makeUser("user");
		await banRow(player.steamId, { reason: "Wallhack", userId: player.id });
		forgetBanLockouts(player.steamId);

		expect(await lockedRoutes(player.cookie)).toEqual([]);

		const me = await call(player.cookie, "GET", "/api/core/me");
		expect(me.status).toBe(200);
		const { ban } = (await me.json()) as {
			ban: { expiresAt: string | null; permanent: boolean; reason: string };
		};
		expect(ban).toMatchObject({
			expiresAt: null,
			permanent: true,
			reason: "Wallhack",
		});
		expect((await call(player.cookie, "GET", "/api/core/viewer")).status).toBe(
			200
		);
		expect((await call(player.cookie, "GET", "/api/core/flags")).status).toBe(
			200
		);

		// The ban page reads the session's own ban, reason included.
		const status = await call(player.cookie, "GET", "/api/core/bans/status");
		expect(status.status).toBe(200);
		const view = (await status.json()) as {
			appeal: unknown;
			ban: { reason: string | null };
			banned: boolean;
		};
		expect(view.banned).toBe(true);
		expect(view.ban.reason).toBe("Wallhack");
		expect(view.appeal).toBeNull();

		// The appeal works from the session, without the sign-in ban token.
		const appeal = await call(player.cookie, "POST", "/api/core/bans/appeal", {
			message: "I was spectating the whole round, please check the demo.",
		});
		expect(appeal.status).toBe(201);
		const after = (await (
			await call(player.cookie, "GET", "/api/core/bans/status")
		).json()) as { appeal: { number: number } | null };
		expect(after.appeal?.number).toBeGreaterThan(0);

		// Better Auth: get-session and sign-out stay, the rest is refused.
		const session = await call(player.cookie, "GET", "/api/auth/get-session");
		expect(session.status).toBe(200);
		const list = await call(player.cookie, "GET", "/api/auth/list-sessions");
		expect(list.status).toBe(403);
		expect(await errorCode(list)).toBe("BANNED");
	});

	test("the Steam sign-in still opens for the launcher and the phone app", async () => {
		const player = await makeUser("user");
		await banRow(player.steamId);
		forgetBanLockouts(player.steamId);

		// The apps open this as a page, so it must lead to Steam (#3649).
		const start = await call(
			player.cookie,
			"GET",
			`/api/auth/steam/sign-in?${new URLSearchParams({
				callbackURL: "hype://auth",
				codeChallenge: "a".repeat(43),
				codeChallengeMethod: "S256",
			})}`
		);
		expect(start.status).toBe(302);
		expect(new URL(start.headers.get("location") ?? "").hostname).toBe(
			"steamcommunity.com"
		);
		// The way back is the plugin's own answer, not the lockout's.
		const back = await call(
			player.cookie,
			"GET",
			`/api/auth/steam/callback?state=${"x".repeat(32)}`
		);
		expect(back.status).toBe(302);

		// Linking stays closed.
		const link = await call(player.cookie, "POST", "/api/auth/oauth2/link", {
			callbackURL: "/",
			providerId: "discord",
		});
		expect(link.status).toBe(403);
		expect(await errorCode(link)).toBe("BANNED");
	});

	test("an auth address opened as a page leads to the ban page", async () => {
		const player = await makeUser("user");
		await banRow(player.steamId);
		forgetBanLockouts(player.steamId);

		for (const path of [
			"/api/auth/oauth2/authorize?client_id=any&response_type=code",
			"/api/auth/callback/discord?code=any&state=any",
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const res = await call(player.cookie, "GET", path);
			expect(`${path} ${res.status}`).toBe(`${path} 302`);
			expect(res.headers.get("location")).toBe("/banned");
			expect(res.headers.get("cache-control")).toBe("no-store");
		}
	});

	test("the Better Auth mirror alone locks the account too", async () => {
		const player = await makeUser("user");
		await UserModel.updateOne(
			{ _id: player.id },
			{ $set: { banExpires: new Date(Date.now() + DAY), banned: true } }
		);
		forgetBanLockouts(player.steamId);
		expect(await lockedRoutes(player.cookie)).toEqual([]);
	});

	test("staff, game server bans and the signed out are not locked", async () => {
		const mod = await makeUser("mod");
		await banRow(mod.steamId);
		const limited = await makeUser("user");
		await banRow(limited.steamId, { servers: ["some-server"] });
		const expired = await makeUser("user");
		await banRow(expired.steamId, {
			expiresAt: new Date(Date.now() - DAY),
			permanent: false,
		});
		forgetBanLockouts();

		for (const user of [mod, limited, expired]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const res = await call(user.cookie, "GET", "/api/core/sessions");
			expect(`${user.name} ${res.status}`).toBe(`${user.name} 200`);
			const me = (await (
				await call(user.cookie, "GET", "/api/core/me")
			).json()) as { ban: unknown };
			expect(me.ban).toBeNull();
		}
		expect((await call(null, "GET", "/api/core/sessions")).status).toBe(401);
	});

	test("a lift gives the same session its access back at once", async () => {
		const player = await makeUser("user");
		const row = await banRow(player.steamId);
		forgetBanLockouts(player.steamId);
		expect(await lockedRoutes(player.cookie)).toEqual([]);

		const now = new Date();
		await BanModel.updateOne({ _id: row._id }, { $set: { revokedAt: now } });
		await resyncBans(player.steamId, now);

		const res = await call(player.cookie, "GET", "/api/core/sessions");
		expect(res.status).toBe(200);
		const me = (await (
			await call(player.cookie, "GET", "/api/core/me")
		).json()) as { ban: unknown };
		expect(me.ban).toBeNull();
	});

	test("a ban by staff keeps the player's session, and lifting it opens it again", async () => {
		const mod = await makeUser("mod");
		const player = await makeUser("user");
		const ban = await call(
			mod.cookie,
			"POST",
			`/api/admin/users/${player.id}/ban`,
			{ expiresInDays: 3, reason: "Wallhack" }
		);
		expect(ban.status).toBe(200);
		forgetBanLockouts(player.steamId);
		expect(await lockedRoutes(player.cookie)).toEqual([]);
		const me = (await (
			await call(player.cookie, "GET", "/api/core/me")
		).json()) as { ban: { reason: string } | null };
		expect(me.ban?.reason).toBe("Wallhack");

		const lift = await call(
			mod.cookie,
			"POST",
			`/api/admin/users/${player.id}/unban`,
			{ reason: "Mistake" }
		);
		expect(lift.status).toBe(200);
		expect(await lift.json()).toMatchObject({ pending: false });
		forgetBanLockouts(player.steamId);
		const res = await call(player.cookie, "GET", "/api/core/sessions");
		expect(res.status).toBe(200);
	});

	test("a banned staff member is signed out", async () => {
		const admin = await makeUser("admin");
		const mod = await makeUser("mod");
		const ban = await call(
			admin.cookie,
			"POST",
			`/api/admin/users/${mod.id}/ban`,
			{ expiresInDays: 3, reason: "Abuse" }
		);
		expect(ban.status).toBe(200);
		const res = await call(mod.cookie, "GET", "/api/core/sessions");
		expect(res.status).toBe(401);
	});

	test("only the ban screen's own routes are open", () => {
		expect(isBanOpenPath("GET", "/api/core/me")).toBe(true);
		expect(isBanOpenPath("HEAD", "/api/core/me")).toBe(true);
		expect(isBanOpenPath("POST", "/api/core/bans/appeal")).toBe(true);
		expect(isBanOpenPath("POST", "/api/core/me")).toBe(false);
		// Their own appeal, read and answered on the ban page (#1474).
		expect(isBanOpenPath("GET", "/api/core/bans/appeal")).toBe(true);
		expect(isBanOpenPath("POST", "/api/core/bans/appeal/replies")).toBe(true);
		expect(isBanOpenPath("GET", "/api/core/bans/appeal/replies")).toBe(false);
		expect(isBanOpenPath("GET", "/api/support/tickets")).toBe(false);
		expect(isBanOpenPath("GET", "/api/core/me/settings")).toBe(false);
	});
});
