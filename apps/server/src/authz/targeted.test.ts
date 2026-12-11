// Targeted authorization probes: one test per authz-* finding the generic
// sweeps cannot express (multi-step flows), named after its finding. Fixed
// findings assert the fixed behaviour (regression tests); open ones assert
// the CURRENT behaviour, so a fix flips them and is updated with the fix.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL =
	process.env.AUTHZ_TARGETED_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.GAME_REV_WATCHER = "false";
process.env.CLIENT_IP_HEADER = "x-real-ip";

const {
	GamePresenceModel,
	InventoryItemModel,
	mongoose,
	ProfileModel,
	SessionModel,
	StoreItemModel,
	UserModel,
} = await import("@hype/db");
const { createApp } = await import("../app");
const { auth } = await import("../services");
const { ENV } = await import("../env.server");
const { rotateServerToken } = await import("../services/servers/game");
const { createGameServer, makeUser, mintSession } = await import("./personas");
const { sessionCookie } = await import("../testing/session-users");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const env = { auth, origin: ORIGIN, secret: ENV.BETTER_AUTH_SECRET };
let ip = 0;

function req(
	method: string,
	path: string,
	headers: Record<string, string>,
	body?: unknown
) {
	ip += 1;
	return app.request(path, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers: {
			...(body === undefined ? {} : { "content-type": "application/json" }),
			"idempotency-key": randomUUID(),
			"x-real-ip": `10.44.0.${ip % 250}`,
			...headers,
		},
		method,
		redirect: "manual",
	});
}

const COOKIE_SPLIT_RE = /,(?=\s*[\w.-]+=)/u;

const cookieFrom = (setCookie: string | null) =>
	(setCookie ?? "")
		.split(COOKIE_SPLIT_RE)
		.map((c) => c.split(";")[0]?.trim() ?? "")
		.filter((c) => c.startsWith("hype.session_token="))
		.join("; ");

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all(
		[UserModel, SessionModel, ProfileModel, GamePresenceModel].map((m) =>
			m.init()
		)
	);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("authz-motd-login-csrf: a MOTD link never replaces a full web session", () => {
	async function mintLink(
		server: { id: string; token: string },
		player: { id: string; steamId: string }
	) {
		await GamePresenceModel.deleteMany({ steamId: player.steamId });
		await GamePresenceModel.create({
			installId: randomUUID(),
			lastSeenAt: new Date(),
			serverId: server.id,
			sessionId: `${randomUUID()}:1`,
			startedAt: new Date(),
			steamId: player.steamId,
			userId: player.id,
		});
		const minted = await req(
			"POST",
			`/api/game/v1/players/${player.steamId}/motd-token`,
			{ authorization: `Bearer ${server.token}` },
			{ redirect: "/inventory" }
		);
		expect(minted.status).toBe(200);
		const { url } = (await minted.json()) as { url: string };
		return new URL(url).pathname;
	}

	test("another player's link is burnt and the victim keeps their own session", async () => {
		const server = await createGameServer((id) => rotateServerToken(id));
		const attacker = await makeUser(env, "user", "authz-motd-attacker");
		const victim = await makeUser(env, "user", "authz-motd-victim");
		// The attacker is connected to an official server, so the plugin mints
		// them an ordinary MOTD link (the in-game !site flow) and sends it on.
		const path = await mintLink(server, attacker);
		const victimCookie = sessionCookie(
			await mintSession(env, victim.id),
			env.secret
		);
		const landing = await req("GET", path, { cookie: victimCookie });
		expect(landing.status).toBe(302);
		expect(cookieFrom(landing.headers.get("set-cookie"))).toBe("");
		expect(new URL(landing.headers.get("location") ?? "").pathname).toBe("/");

		const me = await req("GET", "/api/core/me", { cookie: victimCookie });
		expect(me.status).toBe(200);
		const body = (await me.json()) as { user: { id: string } };
		expect(body.user.id).toBe(victim.id);
		// The token was claimed: replaying it (e.g. without a cookie) fails.
		const replay = await req("GET", path, {});
		expect(replay.headers.get("location")).toContain("error=motd_expired");
		expect(await SessionModel.countDocuments({ userId: attacker.id })).toBe(0);
	});

	test("the owner's own full session is kept and redirected to the link target", async () => {
		const server = await createGameServer((id) => rotateServerToken(id));
		const player = await makeUser(env, "user", "authz-motd-owner");
		const path = await mintLink(server, player);
		const cookie = sessionCookie(await mintSession(env, player.id), env.secret);
		const landing = await req("GET", path, { cookie });
		expect(landing.status).toBe(302);
		expect(cookieFrom(landing.headers.get("set-cookie"))).toBe("");
		expect(landing.headers.get("location") ?? "").not.toContain("error");
	});

	test("without a session cookie the link still signs in with a scoped session", async () => {
		const server = await createGameServer((id) => rotateServerToken(id));
		const player = await makeUser(env, "user", "authz-motd-ingame");
		const path = await mintLink(server, player);
		const landing = await req("GET", path, {});
		expect(landing.status).toBe(302);
		const scoped = cookieFrom(landing.headers.get("set-cookie"));
		expect(scoped).not.toBe("");
		const me = await req("GET", "/api/core/me", { cookie: scoped });
		expect(((await me.json()) as { user: { id: string } }).user.id).toBe(
			player.id
		);
	});
});

describe("authz-mod-titanium-self-mint: Titanium grants are admin-only and capped on the market", () => {
	test("a moderator can neither search the catalog nor grant Titanium", async () => {
		const mod = await makeUser(env, "mod", "authz-titanium-mod");
		const cookie = sessionCookie(await mintSession(env, mod.id), env.secret);
		const base = await StoreItemModel.create({
			name: "Authz Mod Crown",
			price: 500,
			quality: "Common",
			type: "Miscellaneous",
		});
		const grant = await req(
			"POST",
			"/api/inventory/admin/titanium",
			{ cookie, origin: ORIGIN },
			{ itemId: String(base._id), steamId: mod.steamId }
		);
		expect(grant.status).toBe(403);
		const catalog = await req("GET", "/api/inventory/admin/catalog?q=Authz", {
			cookie,
		});
		expect(catalog.status).toBe(403);
		expect(
			await StoreItemModel.countDocuments({
				name: base.name,
				quality: "Titanium",
			})
		).toBe(0);
	});

	test("an admin's Titanium grant is listable at most at 2x the base shop price", async () => {
		const admin = await makeUser(env, "admin", "authz-titanium-admin");
		const cookie = sessionCookie(await mintSession(env, admin.id), env.secret);
		// Self-grants are refused: a second admin grants it.
		const granter = await makeUser(env, "admin", "authz-titanium-granter");
		const granterCookie = sessionCookie(
			await mintSession(env, granter.id),
			env.secret
		);
		const base = await StoreItemModel.create({
			isMarketable: true,
			isTradable: true,
			name: "Authz Crown",
			price: 500,
			quality: "Common",
			type: "Miscellaneous",
		});
		const self = await req(
			"POST",
			"/api/inventory/admin/titanium",
			{ cookie, origin: ORIGIN },
			{ itemId: String(base._id), steamId: admin.steamId }
		);
		expect(self.status).toBe(403);
		expect(
			((await self.json()) as { error: { code: string } }).error.code
		).toBe("SELF_GRANT_FORBIDDEN");
		const grant = await req(
			"POST",
			"/api/inventory/admin/titanium",
			{ cookie: granterCookie, origin: ORIGIN },
			{ itemId: String(base._id), steamId: admin.steamId }
		);
		expect(grant.status).toBe(200);
		const { inventoryId } = (await grant.json()) as { inventoryId: string };

		// The Titanium variant has price 0; the cap is 2x the base ($5 → $10).
		const tooHigh = await req(
			"POST",
			"/api/market/listings",
			{ cookie, origin: ORIGIN },
			{ inventoryItemId: inventoryId, price: 10.01 }
		);
		expect(tooHigh.status).toBe(400);
		expect(
			((await tooHigh.json()) as { error: { code: string } }).error.code
		).toBe("PRICE_TOO_HIGH");
		const capped = await req(
			"POST",
			"/api/market/listings",
			{ cookie, origin: ORIGIN },
			{ inventoryItemId: inventoryId, price: 10 }
		);
		expect([200, 201]).toContain(capped.status);
	});

	test("a Titanium item whose base has no shop price cannot be listed", async () => {
		const admin = await makeUser(env, "admin", "authz-titanium-free");
		const cookie = sessionCookie(await mintSession(env, admin.id), env.secret);
		const granter = await makeUser(env, "admin", "authz-titanium-free-granter");
		const granterCookie = sessionCookie(
			await mintSession(env, granter.id),
			env.secret
		);
		const base = await StoreItemModel.create({
			name: "Authz Free Medal",
			price: 0,
			quality: "Unique",
			type: "Miscellaneous",
		});
		const grant = await req(
			"POST",
			"/api/inventory/admin/titanium",
			{ cookie: granterCookie, origin: ORIGIN },
			{ itemId: String(base._id), steamId: admin.steamId }
		);
		expect(grant.status).toBe(200);
		const { inventoryId } = (await grant.json()) as { inventoryId: string };
		const listing = await req(
			"POST",
			"/api/market/listings",
			{ cookie, origin: ORIGIN },
			{ inventoryItemId: inventoryId, price: 50 }
		);
		expect(listing.status).toBe(400);
		expect(
			((await listing.json()) as { error: { code: string } }).error.code
		).toBe("NO_REFERENCE_PRICE");
	});
});

describe("authz-market-flags-unenforced: isMarketable / isTradable are never checked", () => {
	test("an item flagged non-marketable is listed on the market", async () => {
		const user = await makeUser(env, "user", "authz-flags-user");
		const cookie = sessionCookie(await mintSession(env, user.id), env.secret);
		const bound = await StoreItemModel.create({
			isGiftable: false,
			isMarketable: false,
			isTradable: false,
			name: "Authz Account-Bound Medal",
			price: 0,
			quality: "Unique",
			type: "Miscellaneous",
		});
		const [inv] = await InventoryItemModel.create([
			{ itemId: bound._id, steamId: user.steamId, userId: user.id },
		]);
		const listing = await req(
			"POST",
			"/api/market/listings",
			{ cookie, origin: ORIGIN },
			{ inventoryItemId: String(inv?._id), price: 5000 }
		);
		expect([200, 201]).toContain(listing.status);
	});
});
