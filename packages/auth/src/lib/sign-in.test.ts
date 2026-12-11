// bun test packages/auth/src/lib/sign-in.test.ts
// The first-sign-in hook end to end through the Steam callback, on an
// in-memory Better Auth instance (Steam's check_authentication is faked):
// it runs once, on the sign-in that creates the Steam login, and its failure
// never fails the sign-in. apps/server welcome.test.ts runs the same flow on
// MongoDB with the real welcome notification.
import { describe, expect, test } from "bun:test";

import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import type { SteamSignInEvent } from "../plugins/steam";
import { STEAM_OPENID_ENDPOINT, steam } from "../plugins/steam";
import type { FirstSignInHook } from "./sign-in";
import { steamSignInHandler } from "./sign-in";

const BASE = "http://localhost:3000";
const STEAM_ID = "76561198000000077";

const fakeSteam = (async () =>
	new Response(
		"ns:http://specs.openid.net/auth/2.0\nis_valid:true\n"
	)) as unknown as typeof fetch;

type Rows = Record<string, unknown>[];

function setup(
	onFirstSignIn: FirstSignInHook,
	seed: { account?: Rows; user?: Rows } = {}
) {
	const profiles: SteamSignInEvent[] = [];
	const errors: unknown[] = [];
	const auth = betterAuth({
		baseURL: BASE,
		database: memoryAdapter({
			account: seed.account ?? [],
			session: [],
			user: seed.user ?? [],
			verification: [],
		}),
		plugins: [
			steam({
				fetch: fakeSteam,
				onSignIn: steamSignInHandler({
					ensureProfile: (event) => {
						profiles.push(event);
						return Promise.resolve();
					},
					logError: (_message, error) => errors.push(error),
					onFirstSignIn,
				}),
			}),
		],
		secret: "test-secret-test-secret-test-secret",
		user: {
			additionalFields: {
				steamId: { input: false, required: false, type: "string" },
			},
		},
	});
	return { auth, errors, profiles };
}

type Auth = ReturnType<typeof setup>["auth"];

const cookiesOf = (res: Response) =>
	res.headers
		.getSetCookie()
		.map((c) => c.split(";")[0])
		.join("; ");

/** sign-in, Steam, callback: the callback's response. */
async function signIn(auth: Auth): Promise<Response> {
	const start = await auth.handler(
		new Request(`${BASE}/api/auth/steam/sign-in?callbackURL=%2F`)
	);
	const returnTo =
		new URL(start.headers.get("location") ?? "").searchParams.get(
			"openid.return_to"
		) ?? "";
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
	return auth.handler(
		new Request(callback.toString(), { headers: { cookie: cookiesOf(start) } })
	);
}

function expectSignedIn(res: Response) {
	expect(res.status).toBe(302);
	expect(res.headers.get("location")).toBe("/");
	expect(cookiesOf(res)).toContain(".session_token=");
}

describe("first sign-in hook", () => {
	test("runs once, on the sign-in that creates the account", async () => {
		const calls: SteamSignInEvent[] = [];
		const { auth, profiles } = setup((event) => {
			calls.push(event);
		});
		expectSignedIn(await signIn(auth));
		expectSignedIn(await signIn(auth));
		expectSignedIn(await signIn(auth));
		expect(calls).toHaveLength(1);
		expect(calls[0]?.firstSignIn).toBe(true);
		expect(calls[0]?.isNewUser).toBe(true);
		expect(calls[0]?.steamId).toBe(STEAM_ID);
		// The Profile upsert still runs on every sign-in.
		expect(profiles.map((p) => p.firstSignIn)).toEqual([true, false, false]);
	});

	/** The hook fails; sign-in, the Profile upsert and later sign-ins do not. */
	async function expectHookFailureSwallowed(hook: FirstSignInHook) {
		const { auth, errors, profiles } = setup(hook);
		expectSignedIn(await signIn(auth));
		expect(errors).toHaveLength(1);
		expect(profiles).toHaveLength(1);
		// Next sign-in: not the first, no second attempt.
		expectSignedIn(await signIn(auth));
		expect(errors).toHaveLength(1);
	}

	test("a hook that rejects never fails the sign-in", async () => {
		await expectHookFailureSwallowed(() =>
			Promise.reject(new Error("insert failed"))
		);
	});

	test("a hook that throws synchronously never fails the sign-in", async () => {
		await expectHookFailureSwallowed(() => {
			throw new Error("insert failed");
		});
	});

	test("an imported legacy account (user and Steam login exist) is not welcomed", async () => {
		const calls: SteamSignInEvent[] = [];
		const now = new Date();
		const { auth } = setup(
			(event) => {
				calls.push(event);
			},
			{
				account: [
					{
						accountId: STEAM_ID,
						createdAt: now,
						id: "legacy-account",
						providerId: "steam",
						updatedAt: now,
						userId: "legacy-user",
					},
				],
				user: [
					{
						createdAt: now,
						email: `${STEAM_ID}@steam.invalid`,
						emailVerified: false,
						id: "legacy-user",
						name: "Old Timer",
						steamId: STEAM_ID,
						updatedAt: now,
					},
				],
			}
		);
		expectSignedIn(await signIn(auth));
		expect(calls).toHaveLength(0);
	});

	test("a player first seen on a game server is welcomed on their first sign-in", async () => {
		const calls: SteamSignInEvent[] = [];
		const now = new Date();
		const { auth } = setup(
			(event) => {
				calls.push(event);
			},
			{
				user: [
					{
						createdAt: now,
						email: `${STEAM_ID}@steam.invalid`,
						emailVerified: false,
						id: "game-user",
						name: "Seen In Game",
						steamId: STEAM_ID,
						updatedAt: now,
					},
				],
			}
		);
		expectSignedIn(await signIn(auth));
		expectSignedIn(await signIn(auth));
		expect(calls).toHaveLength(1);
		expect(calls[0]?.firstSignIn).toBe(true);
		expect(calls[0]?.isNewUser).toBe(false);
		expect(calls[0]?.user.id).toBe("game-user");
	});
});
