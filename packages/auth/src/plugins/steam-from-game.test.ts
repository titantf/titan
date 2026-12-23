// "Continue with Steam" in the in-game browser (#1561): the player holds the
// limited session of the game, signs in with Steam in the same window and gets
// an ordinary one. That session's "do not remember" cookie must not carry over.
import { expect, test } from "bun:test";

import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { makeSignature } from "better-auth/crypto";

import { STEAM_OPENID_ENDPOINT, steam } from "./steam";

const BASE = "http://localhost:3000";
const SECRET = "test-secret-test-secret-test-secret";
const STEAM_ID = "76561198000000001";
const KEPT_RE = /Max-Age=[1-9]/i;
const CLEARED_RE = /Max-Age=0/i;

const fakeSteam = (async () =>
	new Response(
		"ns:http://specs.openid.net/auth/2.0\nis_valid:true\n"
	)) as unknown as typeof fetch;

const pairs = (res: Response) =>
	res.headers.getSetCookie().map((line) => line.split(";")[0] ?? "");

test("a Steam sign-in over an in-game session is an ordinary one", async () => {
	const auth = betterAuth({
		baseURL: BASE,
		database: memoryAdapter({
			account: [],
			session: [],
			user: [],
			verification: [],
		}),
		plugins: [steam({ fetch: fakeSteam })],
		secret: SECRET,
		user: {
			additionalFields: {
				steamId: { input: false, required: false, type: "string" },
			},
		},
	});
	const { authCookies } = await auth.$context;
	const { name } = authCookies.dontRememberToken;
	const signed = `true.${await makeSignature("true", SECRET)}`;
	const inGame = `${name}=${encodeURIComponent(signed)}`;

	const start = await auth.handler(
		new Request(`${BASE}/api/auth/steam/sign-in?callbackURL=/plus`, {
			headers: { cookie: inGame },
		})
	);
	expect(start.status).toBe(302);
	const steamUrl = new URL(start.headers.get("location") ?? "");
	const returnTo = steamUrl.searchParams.get("openid.return_to") ?? "";
	const claimed = `https://steamcommunity.com/openid/id/${STEAM_ID}`;
	const callback = new URL(returnTo);
	for (const [key, value] of Object.entries({
		"openid.assoc_handle": "1",
		"openid.claimed_id": claimed,
		"openid.identity": claimed,
		"openid.mode": "id_res",
		"openid.ns": "http://specs.openid.net/auth/2.0",
		"openid.op_endpoint": STEAM_OPENID_ENDPOINT,
		"openid.response_nonce": "n",
		"openid.return_to": returnTo,
		"openid.sig": "s",
		"openid.signed":
			"signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle",
	})) {
		callback.searchParams.set(key, value);
	}
	const done = await auth.handler(
		new Request(callback.toString(), {
			headers: { cookie: [inGame, ...pairs(start)].join("; ") },
		})
	);
	expect(done.status).toBe(302);
	expect(done.headers.get("location")).toContain("/plus");
	const lines = done.headers.getSetCookie();
	const lineOf = (cookie: string) =>
		lines.find((line) => line.startsWith(`${cookie}=`)) ?? "";
	// Kept for the normal time, and the old marker is gone.
	expect(lineOf(authCookies.sessionToken.name)).toMatch(KEPT_RE);
	expect(lineOf(name)).toMatch(CLEARED_RE);
});
