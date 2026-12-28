// Shared setup of the sign-in tests (steam.test.ts and the linked-account
// cases it loads): `auth.handler` against a throwaway database with Steam and
// GitHub stubbed. One file owns the database and the fetch stub, so every case
// runs in the same process as steam.test.ts.
import { expect } from "bun:test";

import { createDb, mongoose } from "@hype/db";
import { testDatabaseUrl } from "@hype/db/testing";

import { createAuth } from "../src/index";
import { STEAM_OPENID_ENDPOINT } from "../src/plugins/steam";

const DB_URL = testDatabaseUrl("auth");
export const BASE = "http://localhost:3000";
export const AUTH = `${BASE}/api/auth`;
export const STEAM_ID = "76561198000000042";
const CLAIMED_ID = `https://steamcommunity.com/openid/id/${STEAM_ID}`;
const SIGNED =
	"signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle";

/** Steam's `check_authentication` answer for the next callbacks. */
export const steam = { calls: 0, verdict: "is_valid:true" };
export const realFetch = globalThis.fetch;
const stubFetch = ((input: string | URL | Request, init?: RequestInit) => {
	const url = String(input instanceof Request ? input.url : input);
	if (url.startsWith(STEAM_OPENID_ENDPOINT)) {
		steam.calls += 1;
		return Promise.resolve(
			new Response(`ns:http://specs.openid.net/auth/2.0\n${steam.verdict}\n`)
		);
	}
	const github = githubAnswer(url, init);
	if (github) {
		return Promise.resolve(github);
	}
	return realFetch(input, init);
}) as typeof fetch;
globalThis.fetch = stubFetch;

/**
 * GitHub's side of the OAuth round trip. The authorization code names the
 * GitHub user: "code-<id>" exchanges for the token "gho-<id>", and that token
 * reads the profile of GitHub user <id>.
 */
const GITHUB_USERS: Record<string, { email: string | null; login: string }> = {
	"4242": { email: null, login: "octo-link" },
	"5151": { email: "stranger@example.com", login: "stranger" },
};
function githubAnswer(url: string, init?: RequestInit): Response | null {
	if (url.startsWith("https://github.com/login/oauth/access_token")) {
		const code = new URLSearchParams(String(init?.body ?? "")).get("code");
		return Response.json({
			access_token: `gho-${code?.replace("code-", "")}`,
			scope: "read:user",
			token_type: "bearer",
		});
	}
	if (!url.startsWith("https://api.github.com/user")) {
		return null;
	}
	const authorization = new Headers(init?.headers).get("authorization") ?? "";
	const id = authorization.replace("Bearer gho-", "");
	const user = GITHUB_USERS[id];
	if (!user) {
		return new Response("Bad credentials", { status: 401 });
	}
	if (url.endsWith("/user/emails")) {
		return user.email
			? Response.json([{ email: user.email, primary: true, verified: true }])
			: new Response("Not Found", { status: 404 });
	}
	return Response.json({
		avatar_url: "https://avatars.githubusercontent.com/u/1",
		email: user.email,
		id: Number(id),
		login: user.login,
		name: user.login,
	});
}

/** onAccountLinked calls, for the Contributor check after a link. */
export const linkedCalls: { providerId: string; userId: string }[] = [];

// No background index builds: only Profile is under test (built in beforeAll).
const db = await createDb(
	{ DATABASE_URL: DB_URL },
	{ appName: "auth-test", autoCreate: false, autoIndex: false }
);
export const auth = createAuth(
	{
		BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-123",
		BETTER_AUTH_URL: AUTH,
		CORS_ORIGIN: BASE,
		DISCORD_CLIENT_ID: "discord-test-id",
		DISCORD_CLIENT_SECRET: "discord-test-secret",
		GITHUB_CLIENT_ID: "github-test-id",
		GITHUB_CLIENT_SECRET: "github-test-secret",
		NODE_ENV: "test",
		POLAR_SUCCESS_URL: `${BASE}/success`,
	},
	db,
	[],
	{
		onAccountLinked: (account) => {
			linkedCalls.push(account);
			return Promise.resolve();
		},
	}
);

interface Started {
	cookie: string;
	returnTo: string;
	state: string;
}

/**
 * Begin sign-in: returns the state cookie and the return_to Steam must echo.
 * `sent` is the cookie the browser already has.
 */
export async function begin(
	callbackURL = "/after",
	sent = ""
): Promise<Started> {
	const res = await auth.handler(
		new Request(
			`${AUTH}/steam/sign-in?callbackURL=${encodeURIComponent(callbackURL)}`,
			{ headers: { origin: BASE, ...(sent ? { cookie: sent } : {}) } }
		)
	);
	expect(res.status).toBe(302);
	const steamUrl = new URL(res.headers.get("location") ?? "");
	const returnTo = steamUrl.searchParams.get("openid.return_to") ?? "";
	const state = new URL(returnTo).searchParams.get("state") ?? "";
	const setCookie = res.headers.get("set-cookie") ?? "";
	const cookie = setCookie.split(";")[0] ?? "";
	return { cookie, returnTo, state };
}

function assertion(
	returnTo: string,
	overrides: Record<string, string> = {}
): URLSearchParams {
	return new URLSearchParams({
		"openid.assoc_handle": "1234567890",
		"openid.claimed_id": CLAIMED_ID,
		"openid.identity": CLAIMED_ID,
		"openid.mode": "id_res",
		"openid.ns": "http://specs.openid.net/auth/2.0",
		"openid.op_endpoint": STEAM_OPENID_ENDPOINT,
		"openid.response_nonce": "2026-10-23T00:00:00Zabc",
		"openid.return_to": returnTo,
		"openid.sig": "c2ln",
		"openid.signed": SIGNED,
		...overrides,
	});
}

/** Steam's redirect back to us (return_to + the openid.* fields). */
export function callback(
	started: Started,
	overrides: Record<string, string> = {},
	cookie = started.cookie
) {
	const url = new URL(started.returnTo);
	for (const [k, v] of assertion(started.returnTo, overrides)) {
		url.searchParams.set(k, v);
	}
	return auth.handler(
		new Request(url.toString(), { headers: cookie ? { cookie } : {} })
	);
}

export const OTHER_STEAM_ID = "76561198000000077";
const OTHER_CLAIMED_ID = `https://steamcommunity.com/openid/id/${OTHER_STEAM_ID}`;

/** Another player's claimed_id and identity; `claimedKey` is already encoded. */
export const otherPair = (claimedKey: string) =>
	`${claimedKey}=${encodeURIComponent(OTHER_CLAIMED_ID)}&${claimedKey.replace("claimed_id", "identity")}=${encodeURIComponent(OTHER_CLAIMED_ID)}`;

/** A callback with a hand-built query: key order and spelling as written. */
export function rawCallback(
	started: Started,
	build: (genuine: string) => string
) {
	const genuine = assertion(started.returnTo).toString();
	return auth.handler(
		new Request(`${started.returnTo}&${build(genuine)}`, {
			headers: { cookie: started.cookie },
		})
	);
}

export const errorOf = (res: Response) =>
	new URL(res.headers.get("location") ?? "", BASE).searchParams.get("error");

export const cookiesOf = (...responses: Response[]) =>
	responses
		.flatMap((res) => res.headers.getSetCookie())
		.map((line) => line.split(";")[0])
		.filter((pair) => pair && !pair.endsWith("="))
		.join("; ");

/** GitHub's redirect back to us after the player approved. */
export const githubCallback = (
	authorizeUrl: string,
	code: string,
	cookie: string
) => {
	const state = new URL(authorizeUrl).searchParams.get("state") ?? "";
	return auth.handler(
		new Request(`${AUTH}/callback/github?code=${code}&state=${state}`, {
			headers: { cookie },
		})
	);
};

export const countGithubAccounts = (accountId: string) =>
	mongoose.connection
		.collection("account")
		.countDocuments({ accountId, providerId: "github" });
