// Login with Titan (#539), the whole flow through the real app: what another
// site gets, and every way it must get nothing.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { isBlockedAuthPath } from "@hype/auth/lib/blocked-paths";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";
import type { TestUser } from "../testing/route-harness";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { BanModel, mongoose, OauthAccessTokenModel, UserModel } = await import(
	"@hype/db"
);
const { forgetBanLockouts } = await import("../lib/ban-gate");
const { newPkce, oauthHarness, REDIRECT } = await import(
	"../testing/oauth-app-fixtures"
);
const site = await oauthHarness();

let owner: TestUser;
let frags: { clientId: string; clientSecret: string };

beforeAll(async () => {
	await resetTestDatabase();
	owner = await site.makeUser("app owner");
	frags = await site.registerApp(owner);
}, 60_000);

afterAll(async () => {
	forgetBanLockouts();
	await clearTestDatabase();
	await mongoose.disconnect();
});

async function ban(user: TestUser) {
	await BanModel.create({
		bannedById: owner.id,
		createdAt: new Date(),
		expiresAt: new Date(Date.now() + 86_400_000),
		lengthSeconds: 86_400,
		reason: "test ban",
		steamId: user.steamId,
		userId: user.id,
	});
	forgetBanLockouts();
}

/** A player who signed in to the app: their access token. */
async function connected(user: TestUser): Promise<string> {
	const { body } = await site.exchange(
		frags,
		await site.signIn(user, frags.clientId)
	);
	expect(body.access_token).toBeString();
	return body.access_token ?? "";
}

describe("a sign-in", () => {
	test("gives Steam ID, name and avatar, and no email", async () => {
		const player = await site.makeUser("scout main");
		const { challenge, verifier } = newPkce();
		const page = await site.authorize(player, frags.clientId, {
			code_challenge: challenge,
		});
		expect(page.pathname).toBe("/connect/authorize");
		expect(page.searchParams.get("code")).toBeNull();

		const back = await site.answerConsent(player, page, true);
		expect(`${back.origin}${back.pathname}`).toBe(REDIRECT);
		expect(back.searchParams.get("state")).toBe("state-1");
		const code = back.searchParams.get("code") ?? "";

		const { body, status } = await site.exchange(frags, { code, verifier });
		expect(status).toBe(200);
		expect(body.access_token).toStartWith("titan_token_");
		expect(body.id_token).toBeString();
		expect(body.refresh_token).toBeUndefined();

		const res = await site.userinfo(body.access_token);
		expect(res.status).toBe(200);
		const claims = (await res.json()) as Record<string, unknown>;
		expect(claims).toMatchObject({
			name: "scout main",
			steam_id: player.steamId,
			sub: player.id,
		});
		expect(JSON.stringify(claims)).not.toContain("@");
		const [, payload = ""] = (body.id_token ?? "").split(".");
		const idToken = Buffer.from(payload, "base64url").toString();
		expect(JSON.parse(idToken)).toMatchObject({
			aud: frags.clientId,
			steam_id: player.steamId,
			sub: player.id,
		});
		expect(idToken).not.toContain("@");
	});

	test("gives the name without the player's colour codes (#4181)", async () => {
		const player = await site.makeUser("<#ef8141>Red Fox");
		const res = await site.userinfo(await connected(player));
		expect(res.status).toBe(200);
		expect((await res.json()) as unknown).toMatchObject({
			family_name: "Fox",
			given_name: "Red",
			name: "Red Fox",
			steam_id: player.steamId,
		});
	});

	test("asks once: the next sign-in goes straight back", async () => {
		const player = await site.makeUser();
		await connected(player);
		const target = await site.authorize(player, frags.clientId, {
			code_challenge: newPkce().challenge,
		});
		expect(`${target.origin}${target.pathname}`).toBe(REDIRECT);
		expect(target.searchParams.get("code")).toBeString();
	});

	test("a signed-out player signs in with Steam first", async () => {
		const target = await site.authorize(null, frags.clientId, {
			code_challenge: newPkce().challenge,
		});
		expect(target.pathname).toBe("/connect/login");
	});

	test("Cancel sends the site an error and no code", async () => {
		const player = await site.makeUser();
		const page = await site.authorize(player, frags.clientId, {
			code_challenge: newPkce().challenge,
		});
		const back = await site.answerConsent(player, page, false);
		expect(back.searchParams.get("error")).toBe("access_denied");
		expect(back.searchParams.get("code")).toBeNull();
	});
});

describe("the discovery document", () => {
	test("promises only what titan.tf does", async () => {
		for (const name of ["openid-configuration", "oauth-authorization-server"]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			const res = await site.app.request(`/api/auth/.well-known/${name}`);
			expect(res.status).toBe(200);
			expect(res.headers.get("content-type")).toStartWith("application/json");
			const document = (await res.json()) as Record<string, unknown>;
			expect(document).toMatchObject({
				backchannel_logout_supported: false,
				code_challenge_methods_supported: ["S256"],
				prompt_values_supported: ["none", "consent"],
				token_endpoint_auth_methods_supported: ["client_secret_basic"],
			});
			expect(document.end_session_endpoint).toBeUndefined();
			// Every address in it is one a browser or a server may call.
			for (const [key, value] of Object.entries(document)) {
				if (key.endsWith("_endpoint")) {
					const { pathname } = new URL(String(value));
					expect(
						isBlockedAuthPath(pathname.replace("/api/auth", ""))
					).toBeNull();
				}
			}
		}
	});
});

describe("a request that is not right", () => {
	test("wrong redirect: the browser never goes to it", async () => {
		const player = await site.makeUser();
		for (const redirect of [
			"https://evil.example/callback",
			`${REDIRECT}/`,
			`${REDIRECT}?next=evil`,
			"https://frags.example/other",
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			const target = await site.authorize(player, frags.clientId, {
				code_challenge: newPkce().challenge,
				redirect_uri: redirect,
			});
			expect(target.origin).toBe(site.origin);
			expect(target.pathname).toBe("/connect/error");
			expect(target.searchParams.get("error")).toBe("invalid_redirect");
			expect(target.searchParams.get("code")).toBeNull();
		}
	});

	test("the registered address over plain http is refused too", async () => {
		const player = await site.makeUser();
		const target = await site.authorize(player, frags.clientId, {
			code_challenge: newPkce().challenge,
			redirect_uri: REDIRECT.replace("https:", "http:"),
		});
		expect(target.origin).toBe(site.origin);
		expect(target.searchParams.get("error")).toBeString();
		expect(target.searchParams.get("code")).toBeNull();
	});

	test("unknown app: no redirect to the asked address", async () => {
		const player = await site.makeUser();
		const target = await site.authorize(player, "titan_nobody", {
			code_challenge: newPkce().challenge,
		});
		expect(target.origin).toBe(site.origin);
		// Our page says what is wrong; Better Auth's ends on the home page.
		expect(target.pathname).toBe("/connect/error");
		expect(target.searchParams.get("error")).toBe("invalid_client");
	});

	test("no PKCE, or the plain kind: refused before the consent page", async () => {
		const player = await site.makeUser();
		for (const fields of [
			{ code_challenge_method: undefined },
			{ code_challenge: "a".repeat(43), code_challenge_method: "plain" },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			const target = await site.authorize(player, frags.clientId, fields);
			expect(target.searchParams.get("error")).toBe("invalid_request");
			expect(target.searchParams.get("code")).toBeNull();
		}
	});

	test("claims of the profile scope without that scope are refused", async () => {
		const player = await site.makeUser();
		const query = new URLSearchParams({
			claims: JSON.stringify({ userinfo: { name: null } }),
			client_id: frags.clientId,
			code_challenge: newPkce().challenge,
			code_challenge_method: "S256",
			redirect_uri: REDIRECT,
			response_type: "code",
			scope: "openid",
			state: "state-1",
		});
		const res = await site.app.request(`/api/auth/oauth2/authorize?${query}`, {
			headers: { cookie: player.cookie },
		});
		expect(res.status).toBe(400);
		expect(await res.json()).toMatchObject({ error: "invalid_request" });
	});

	test("a changed consent page address is refused", async () => {
		const player = await site.makeUser();
		const page = await site.authorize(player, frags.clientId, {
			code_challenge: newPkce().challenge,
			scope: "openid",
		});
		page.searchParams.set("scope", "openid profile");
		const res = await site.call(player, "POST", "/api/auth/oauth2/consent", {
			accept: true,
			oauth_query: page.search.slice(1),
		});
		expect(res.status).toBe(400);
	});
});

describe("a code", () => {
	test("works once; a replay also ends the token it gave", async () => {
		const player = await site.makeUser();
		const signIn = await site.signIn(player, frags.clientId);
		const first = await site.exchange(frags, signIn);
		expect(first.status).toBe(200);
		expect((await site.userinfo(first.body.access_token)).status).toBe(200);

		const replay = await site.exchange(frags, signIn);
		expect(replay.status).toBe(400);
		expect(replay.body.error).toBe("invalid_grant");
		expect(replay.body.access_token).toBeUndefined();
		expect((await site.userinfo(first.body.access_token)).ok).toBe(false);
	});

	test("needs the right verifier and redirect address", async () => {
		const player = await site.makeUser();
		const { code } = await site.signIn(player, frags.clientId);
		const wrong = await site.exchange(frags, {
			code,
			verifier: newPkce().verifier,
		});
		expect(wrong.body.error).toBe("invalid_grant");

		const second = await site.signIn(player, frags.clientId);
		const elsewhere = await site.exchange(frags, second, {
			redirect_uri: "https://frags.example/other",
		});
		expect(elsewhere.status).toBe(400);
		expect(elsewhere.body.access_token).toBeUndefined();

		const third = await site.signIn(player, frags.clientId);
		const bare = await site.token(frags, {
			code: third.code,
			grant_type: "authorization_code",
			redirect_uri: REDIRECT,
		});
		expect(bare.body.error).toBe("invalid_request");
	});

	test("is no use to another app or without the secret", async () => {
		const player = await site.makeUser();
		const other = await site.registerApp(await site.makeUser(), "Other App");
		const stolen = await site.exchange(
			other,
			await site.signIn(player, frags.clientId)
		);
		expect(stolen.body.error).toBe("invalid_grant");
		expect(stolen.body.access_token).toBeUndefined();

		const guessed = await site.exchange(
			{ ...frags, clientSecret: "titan_secret_wrong" },
			await site.signIn(player, frags.clientId)
		);
		expect(guessed.body.error).toBe("invalid_client");
		expect(guessed.body.access_token).toBeUndefined();
	});
});

describe("access that ended", () => {
	test("a revoked consent stops the token, and the site must ask again", async () => {
		const player = await site.makeUser();
		const accessToken = await connected(player);
		const waiting = await site.signIn(player, frags.clientId);

		const res = await site.call(
			player,
			"DELETE",
			`/api/oauth-apps/connected/${frags.clientId}`
		);
		expect(res.status).toBe(200);
		expect((await site.userinfo(accessToken)).ok).toBe(false);
		// A code given out before the revoke is worth nothing either.
		const late = await site.exchange(frags, waiting);
		expect(late.body.error).toBe("invalid_grant");
		const target = await site.authorize(player, frags.clientId, {
			code_challenge: newPkce().challenge,
		});
		expect(target.pathname).toBe("/connect/authorize");
	});

	test("a banned player can't sign in, and earlier tokens stop", async () => {
		const player = await site.makeUser();
		const accessToken = await connected(player);
		const waiting = await site.signIn(player, frags.clientId);
		await ban(player);

		expect((await site.userinfo(accessToken)).status).toBe(401);
		const late = await site.exchange(frags, waiting);
		expect(late.body.error).toBe("invalid_grant");
		const query = new URLSearchParams({
			client_id: frags.clientId,
			code_challenge: newPkce().challenge,
			code_challenge_method: "S256",
			redirect_uri: REDIRECT,
			response_type: "code",
		});
		const res = await site.app.request(`/api/auth/oauth2/authorize?${query}`, {
			headers: { cookie: player.cookie },
		});
		// The browser is on this address: it goes to the ban page.
		expect(res.status).toBe(302);
		expect(res.headers.get("location")).toBe("/banned");
	});

	test("a deleted player's code and token give nothing", async () => {
		const player = await site.makeUser();
		const accessToken = await connected(player);
		const waiting = await site.signIn(player, frags.clientId);
		await UserModel.deleteOne({ _id: player.id });

		const late = await site.exchange(frags, waiting);
		expect(late.status).toBe(400);
		expect(late.body.access_token).toBeUndefined();
		expect((await site.userinfo(accessToken)).ok).toBe(false);
	});

	test("a banned owner's app stops for everybody", async () => {
		const badOwner = await site.makeUser();
		const app = await site.registerApp(badOwner, "Shady Stats");
		const player = await site.makeUser();
		const { body } = await site.exchange(
			app,
			await site.signIn(player, app.clientId)
		);
		expect((await site.userinfo(body.access_token)).status).toBe(200);
		await ban(badOwner);
		expect((await site.userinfo(body.access_token)).status).toBe(401);
	});

	test("deleting an app ends its tokens and sign-ins", async () => {
		const maker = await site.makeUser();
		const app = await site.registerApp(maker, "Short Lived");
		const player = await site.makeUser();
		const { body } = await site.exchange(
			app,
			await site.signIn(player, app.clientId)
		);
		const res = await site.call(
			maker,
			"DELETE",
			`/api/oauth-apps/${app.clientId}`
		);
		expect(res.status).toBe(200);
		expect((await site.userinfo(body.access_token)).ok).toBe(false);
		expect(
			await OauthAccessTokenModel.countDocuments({ clientId: app.clientId })
		).toBe(0);
		const target = await site.authorize(player, app.clientId, {
			code_challenge: newPkce().challenge,
		});
		expect(target.searchParams.get("error")).toBe("invalid_client");
	});
});
