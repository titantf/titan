// A session signed in from the game (scope `game-motd`) over HTTP (#1561):
// pages answer with the player's own data, every refused route answers 403
// SCOPE before it does anything, and routes that work except for one field
// refuse only that field.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { clearTestDatabase, resetTestDatabase } from "../../testing/db";
import { loadTestApp } from "../../testing/test-app";

const { app, authEnv } = await loadTestApp({
	CLIENT_IP_HEADER: "x-real-ip",
});
const { mongoose, ProfileModel, SessionModel, UserModel } = await import(
	"@hype/db"
);
const { makeUser, mintSession, newKey } = await import("../../authz/personas");
const { sessionCookie } = await import("../../testing/session-users");
const { IN_GAME_DECISIONS } = await import("./decision");

const PARAM_RE = /:\w+/g;
const TRADE_URL =
	"https://steamcommunity.com/tradeoffer/new/?partner=1&token=abcdefgh";

let player: { id: string; steamId: string };
let friend: { id: string; steamId: string };
let inGame = "";
let onWeb = "";
let ip = 0;

beforeAll(async () => {
	await resetTestDatabase();
	player = await makeUser(authEnv, "user", "in-game-player");
	friend = await makeUser(authEnv, "user", "in-game-friend");
	const cookie = async (scoped: boolean) =>
		sessionCookie(
			await mintSession(authEnv, player.id, scoped),
			authEnv.secret
		);
	inGame = await cookie(true);
	onWeb = await cookie(false);
}, 120_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

async function call(
	cookie: string,
	method: string,
	path: string,
	body: unknown = {}
) {
	ip += 1;
	const res = await app.request(path, {
		body: method === "GET" ? undefined : JSON.stringify(body),
		headers: {
			"content-type": "application/json",
			"idempotency-key": newKey(),
			"x-real-ip": `10.61.${Math.floor(ip / 250)}.${(ip % 250) + 1}`,
			cookie,
			origin: authEnv.origin,
		},
		method,
	});
	const text = await res.text();
	const json = (text.startsWith("{") ? JSON.parse(text) : {}) as Record<
		string,
		unknown
	> & { error?: { code: string } };
	return { code: json.error?.code ?? "", json, status: res.status };
}

const profileOf = () =>
	ProfileModel.findOne({ userId: player.id }).lean<{
		contactEmail?: string;
		lastSeenWebAt?: Date;
		tradeUrl?: string;
	}>();

describe("in game counts as signed in", () => {
	for (const path of [
		"/api/commerce/plus",
		"/api/commerce/cart",
		"/api/core/home",
		"/api/core/player-settings",
		"/api/guilds/me",
		"/api/inventory/loadout",
		"/api/market/listings/mine",
		"/api/progression/contracts/mine",
		"/api/progression/hub",
		"/api/social/feed",
	]) {
		test(`GET ${path} loads`, async () => {
			const own = await call(onWeb, "GET", path);
			const game = await call(inGame, "GET", path);
			expect(`${path} ${game.status}`).toBe(`${path} ${own.status}`);
			expect(game.status).toBe(200);
		});
	}

	test("Titan+ answers with the player's own status", async () => {
		const { json } = await call(inGame, "GET", "/api/commerce/plus");
		expect(json.status).not.toBeNull();
	});

	test("the shell knows the session came from the game", async () => {
		for (const path of ["/api/core/me", "/api/core/viewer"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one route after another
			expect((await call(inGame, "GET", path)).json.inGame).toBe(true);
			expect((await call(onWeb, "GET", path)).json.inGame).toBeUndefined();
		}
	});
});

describe("what needs the normal Steam sign-in", () => {
	test("every refused route answers 403 SCOPE", async () => {
		const refused = IN_GAME_DECISIONS.filter(([, d]) => d !== "allow");
		expect(refused.length).toBeGreaterThan(80);
		const wrong: string[] = [];
		for (const [entry] of refused) {
			const [method = "", path = ""] = entry.split(" ");
			// biome-ignore lint/performance/noAwaitInLoops: one probe after another
			const res = await call(inGame, method, path.replace(PARAM_RE, "1"));
			if (!(res.status === 403 && res.code === "SCOPE")) {
				wrong.push(`${entry}: ${res.status} ${res.code}`);
			}
		}
		expect(wrong).toEqual([]);
	}, 60_000);

	test("the Steam sign-in itself is not refused", async () => {
		const res = await app.request("/api/auth/steam/sign-in?callbackURL=/plus", {
			headers: { "x-real-ip": "10.62.0.1", cookie: inGame },
			redirect: "manual",
		});
		expect(res.status).toBe(302);
	});
});

describe("one field that needs Steam", () => {
	test("settings hide the trade secret and refuse a new email or trade link", async () => {
		const game = await call(inGame, "GET", "/api/core/settings");
		const own = await call(onWeb, "GET", "/api/core/settings");
		const secret = (r: typeof own) =>
			(r.json.privacy as { tradeSecret: string }).tradeSecret;
		expect(game.status).toBe(200);
		expect(secret(game)).toBe("");
		expect(secret(own).length).toBeGreaterThan(0);

		const email = await call(inGame, "PATCH", "/api/core/settings/general", {
			contactEmail: "someone@example.com",
		});
		expect(`${email.status} ${email.code}`).toBe("403 SCOPE");
		const link = await call(inGame, "PATCH", "/api/core/settings/privacy", {
			tradeUrl: TRADE_URL,
		});
		expect(`${link.status} ${link.code}`).toBe("403 SCOPE");
		const profile = await profileOf();
		expect(profile?.contactEmail ?? "").toBe("");
		expect(profile?.tradeUrl ?? "").toBe("");
	});

	test("the same form without those changes is saved", async () => {
		const general = await call(inGame, "PATCH", "/api/core/settings/general", {
			contactEmail: "",
			statusText: "from the game",
		});
		expect(general.status).toBe(200);
		const { json } = await call(onWeb, "GET", "/api/core/settings");
		expect((json.general as { statusText: string }).statusText).toBe(
			"from the game"
		);
		const privacy = await call(inGame, "PATCH", "/api/core/settings/privacy", {
			privateInventory: true,
			tradeUrl: "",
		});
		expect(privacy.status).toBe(200);
	});

	test("a saved email and trade link are blank in game and outlive the form", async () => {
		await ProfileModel.updateOne(
			{ userId: player.id },
			{ $set: { contactEmail: "mine@example.com", tradeUrl: TRADE_URL } }
		);
		const { json } = await call(inGame, "GET", "/api/core/settings");
		expect((json.general as { contactEmail: string }).contactEmail).toBe("");
		expect((json.privacy as { tradeUrl: string }).tradeUrl).toBe("");
		const general = await call(inGame, "PATCH", "/api/core/settings/general", {
			contactEmail: "",
			statusText: "still from the game",
		});
		expect(general.status).toBe(200);
		const privacy = await call(inGame, "PATCH", "/api/core/settings/privacy", {
			privateInventory: false,
			tradeUrl: "",
		});
		expect(privacy.status).toBe(200);
		const kept = await profileOf();
		expect(kept?.contactEmail).toBe("mine@example.com");
		expect(kept?.tradeUrl).toBe(TRADE_URL);
		const own = await call(onWeb, "GET", "/api/core/settings");
		expect((own.json.privacy as { tradeUrl: string }).tradeUrl).toBe(TRADE_URL);
	});

	test("the application checklist leaves the account's email out", async () => {
		await UserModel.updateOne(
			{ _id: player.id },
			{ $set: { email: "mine@example.com" } }
		);
		const path = "/api/support/applications/moderator/eligibility";
		const email = async (cookie: string) => {
			const { json } = await call(cookie, "GET", path);
			return (json.known as { email: string | null }).email;
		};
		expect(await email(inGame)).toBeNull();
		expect(await email(onWeb)).toBe("mine@example.com");
	});

	test("get-session keeps the token, address, browser and email to itself", async () => {
		const res = await call(inGame, "GET", "/api/auth/get-session");
		const session = res.json.session as Record<string, unknown>;
		const user = res.json.user as Record<string, unknown>;
		expect(session.scope).toBe("game-motd");
		expect(user.id).toBe(player.id);
		for (const key of ["ipAddress", "token", "userAgent"]) {
			expect(session).not.toHaveProperty(key);
		}
		expect(user).not.toHaveProperty("email");
	});

	test("a cart or supply order for another player is refused", async () => {
		const cart = await call(inGame, "POST", "/api/commerce/cart/checkout", {
			recipientId: friend.id,
		});
		expect(`${cart.status} ${cart.code}`).toBe("403 SCOPE");
		const own = await call(inGame, "POST", "/api/commerce/cart/checkout");
		expect(own.code).not.toBe("SCOPE");
		const supply = await call(
			inGame,
			"POST",
			"/api/commerce/supply/offers/0123456789abcdef01234567/buy",
			{ currency: "gems", price: 1, recipientId: friend.id }
		);
		expect(`${supply.status} ${supply.code}`).toBe("403 SCOPE");
	});

	test("a page beat from the game does not put the player on the web", async () => {
		const beat = await call(inGame, "POST", "/api/core/presence");
		expect(beat.status).toBe(200);
		expect(beat.json.skipped).toBe(true);
		expect((await profileOf())?.lastSeenWebAt ?? null).toBeNull();
	});

	test("the session never becomes a full one", async () => {
		const scoped = await SessionModel.countDocuments({
			scope: "game-motd",
			userId: player.id,
		});
		expect(scoped).toBe(1);
	});
});
