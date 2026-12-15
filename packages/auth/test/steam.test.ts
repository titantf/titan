// Steam OpenID sign-in, the only login method: forged assertions, state
// binding/replay, callbackURL trust, and user/account/profile creation.
// Drives `auth.handler` against a throwaway database with Steam stubbed.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import { createDb, mongoose, ProfileModel } from "@hype/db";
import { testDatabaseUrl } from "@hype/db/testing";

import { createAuth } from "../src/index";
import { STEAM_OPENID_ENDPOINT } from "../src/plugins/steam";

const DB_URL = testDatabaseUrl("auth");
const BASE = "http://localhost:3000";
const AUTH = `${BASE}/api/auth`;
const STEAM_ID = "76561198000000042";
const CLAIMED_ID = `https://steamcommunity.com/openid/id/${STEAM_ID}`;
const SIGNED =
	"signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle";

/** Steam's `check_authentication` answer for the next callbacks. */
let steamVerdict = "is_valid:true";
let steamCalls = 0;
const realFetch = globalThis.fetch;
const stubFetch = ((input: string | URL | Request, init?: RequestInit) => {
	const url = String(input instanceof Request ? input.url : input);
	if (url.startsWith(STEAM_OPENID_ENDPOINT)) {
		steamCalls += 1;
		return Promise.resolve(
			new Response(`ns:http://specs.openid.net/auth/2.0\n${steamVerdict}\n`)
		);
	}
	return realFetch(input, init);
}) as typeof fetch;
globalThis.fetch = stubFetch;

// No background index builds: only Profile is under test (built in beforeAll).
const db = await createDb(
	{ DATABASE_URL: DB_URL },
	{ appName: "auth-test", autoCreate: false, autoIndex: false }
);
const auth = createAuth(
	{
		BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-123",
		BETTER_AUTH_URL: AUTH,
		CORS_ORIGIN: BASE,
		NODE_ENV: "test",
		POLAR_SUCCESS_URL: `${BASE}/success`,
	},
	db
);

beforeAll(async () => {
	await mongoose.connection.dropDatabase();
	await ProfileModel.createIndexes();
}, 60_000);

afterAll(async () => {
	globalThis.fetch = realFetch;
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
});

beforeEach(() => {
	steamVerdict = "is_valid:true";
	steamCalls = 0;
});

interface Started {
	cookie: string;
	returnTo: string;
	state: string;
}

/** Begin sign-in: returns the state cookie and the return_to Steam must echo. */
async function begin(callbackURL = "/after"): Promise<Started> {
	const res = await auth.handler(
		new Request(
			`${AUTH}/steam/sign-in?callbackURL=${encodeURIComponent(callbackURL)}`,
			{ headers: { origin: BASE } }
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
function callback(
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

const OTHER_STEAM_ID = "76561198000000077";
const OTHER_CLAIMED_ID = `https://steamcommunity.com/openid/id/${OTHER_STEAM_ID}`;

/** Another player's claimed_id and identity; `claimedKey` is already encoded. */
const otherPair = (claimedKey: string) =>
	`${claimedKey}=${encodeURIComponent(OTHER_CLAIMED_ID)}&${claimedKey.replace("claimed_id", "identity")}=${encodeURIComponent(OTHER_CLAIMED_ID)}`;

/** A callback with a hand-built query: key order and spelling as written. */
function rawCallback(started: Started, build: (genuine: string) => string) {
	const genuine = assertion(started.returnTo).toString();
	return auth.handler(
		new Request(`${started.returnTo}&${build(genuine)}`, {
			headers: { cookie: started.cookie },
		})
	);
}

const errorOf = (res: Response) =>
	new URL(res.headers.get("location") ?? "", BASE).searchParams.get("error");

describe("steam sign-in", () => {
	test("rejects a forged claimed_id", async () => {
		const s = await begin();
		const other = "https://evil.example/openid/id/76561198000000043";
		const res = await callback(s, {
			"openid.claimed_id": other,
			"openid.identity": other,
		});
		expect(res.status).toBe(302);
		expect(errorOf(res)).toBe("steam_verification_failed");
		expect(steamCalls).toBe(0);
	});

	test("rejects a forged op_endpoint", async () => {
		const s = await begin();
		const res = await callback(s, {
			"openid.op_endpoint": "https://evil.example/openid/login",
		});
		expect(errorOf(res)).toBe("steam_verification_failed");
	});

	test("rejects a return_to that does not match the state", async () => {
		const s = await begin();
		const res = await callback(s, {
			"openid.return_to": `${AUTH}/steam/callback?state=${"x".repeat(32)}`,
		});
		expect(errorOf(res)).toBe("steam_verification_failed");
	});

	test("rejects a missing signed field", async () => {
		const s = await begin();
		const res = await callback(s, {
			"openid.signed": "signed,op_endpoint,claimed_id,identity",
		});
		expect(errorOf(res)).toBe("steam_verification_failed");
	});

	test("rejects when Steam answers is_valid:false", async () => {
		steamVerdict = "is_valid:false";
		const s = await begin();
		const res = await callback(s);
		expect(errorOf(res)).toBe("steam_verification_failed");
		expect(steamCalls).toBe(1);
	});

	test("rejects a callback without the state cookie", async () => {
		const s = await begin();
		const res = await callback(s, {}, "");
		expect(errorOf(res)).toBe("steam_state_mismatch");
	});

	test("rejects a state cookie from another sign-in", async () => {
		const a = await begin();
		const b = await begin();
		const res = await callback(a, {}, b.cookie);
		expect(errorOf(res)).toBe("steam_state_mismatch");
	});

	test("rejects an untrusted callbackURL up front", async () => {
		const res = await auth.handler(
			new Request(
				`${AUTH}/steam/sign-in?callbackURL=${encodeURIComponent("https://evil.example/x")}`,
				{ headers: { origin: BASE } }
			)
		);
		expect(res.status).toBe(403);
	});

	test("happy path creates user, account and profile; replay fails; second sign-in reuses", async () => {
		const ctx = await auth.$context;
		// A legacy profile imported before the user ever signed in.
		// (the migration gives it a placeholder userId until the first sign-in).
		await ProfileModel.create({
			name: "Legacy Name",
			steamId: STEAM_ID,
			userId: new mongoose.Types.ObjectId(),
		});

		const s = await begin("/after");
		const res = await callback(s);
		expect(res.status).toBe(302);
		expect(res.headers.get("location")).toBe("/after");
		expect(res.headers.get("set-cookie") ?? "").toContain("hype.session_token");

		const account = await ctx.internalAdapter.findAccountByKey({
			accountId: STEAM_ID,
			providerId: "steam",
		});
		expect(account).not.toBeNull();
		const user = await ctx.internalAdapter.findUserById(account?.userId ?? "");
		expect(user?.email).toBe(`${STEAM_ID}@steam.invalid`);

		const profiles = await ProfileModel.find({ steamId: STEAM_ID }).lean();
		expect(profiles).toHaveLength(1);
		expect(String(profiles[0]?.userId)).toBe(user?.id ?? "");
		expect(profiles[0]?.name).toBe("Legacy Name");

		// The consumed state cannot be replayed (same cookie, same assertion).
		const replay = await callback(s);
		expect(errorOf(replay)).toBe("steam_state_expired");

		// A fresh sign-in reuses the same user/account/profile.
		const again = await callback(await begin("/after"));
		expect(again.headers.get("location")).toBe("/after");
		const users = await mongoose.connection
			.collection("user")
			.countDocuments({ email: `${STEAM_ID}@steam.invalid` });
		expect(users).toBe(1);
		const accounts = await mongoose.connection
			.collection("account")
			.countDocuments({ accountId: STEAM_ID, providerId: "steam" });
		expect(accounts).toBe(1);
		expect(await ProfileModel.countDocuments({ steamId: STEAM_ID })).toBe(1);
	});

	// A repeated openid.* field must refuse the callback: `URLSearchParams.get`
	// reads the first value and a form body built with `set` keeps the last, so
	// the local checks and Steam could otherwise see two different SteamIDs.
	test.each([
		[
			"before",
			(genuine: string) => `${otherPair("openid.claimed_id")}&${genuine}`,
		],
		[
			"after",
			(genuine: string) => `${genuine}&${otherPair("openid.claimed_id")}`,
		],
		[
			"before, with an encoded dot in the key",
			(genuine: string) => `${otherPair("openid%2Eclaimed_id")}&${genuine}`,
		],
		[
			"after, with an encoded dot in the key",
			(genuine: string) => `${genuine}&${otherPair("openid%2Eclaimed_id")}`,
		],
	] as const)(
		"rejects another SteamID placed %s the genuine values",
		async (_where, build) => {
			const s = await begin();
			const res = await rawCallback(s, build);
			expect(res.status).toBe(302);
			expect(errorOf(res)).toBe("steam_verification_failed");
			expect(res.headers.get("set-cookie") ?? "").not.toContain(
				"session_token"
			);
			expect(steamCalls).toBe(0);
			const accounts = await mongoose.connection
				.collection("account")
				.countDocuments({ accountId: OTHER_STEAM_ID, providerId: "steam" });
			expect(accounts).toBe(0);
		}
	);
});

// #458: the site is also served on a second hostname (hype.titan.tf). The
// state cookie is host-only and Steam returns to BETTER_AUTH_URL's host, so a
// sign-in started there always failed with steam_state_mismatch, silently.
describe("sign-in started on another hostname", () => {
	const OTHER_HOST = "hype.example.test";

	const startVia = (host: string, query: string) =>
		auth.handler(
			new Request(`${AUTH}/steam/sign-in?${query}`, {
				headers: { origin: BASE, "x-forwarded-host": host },
			})
		);

	test("hops to BETTER_AUTH_URL's host first, then signs in there", async () => {
		const errorCallbackURL = "/login?callbackURL=%2Fafter";
		const query = new URLSearchParams({
			callbackURL: "/after",
			errorCallbackURL,
		});
		const hop = await startVia(OTHER_HOST, query.toString());
		expect(hop.status).toBe(302);
		// No state is issued on the wrong host.
		expect(hop.headers.get("set-cookie") ?? "").not.toContain("steam_state");
		const next = new URL(hop.headers.get("location") ?? "");
		expect(`${next.origin}${next.pathname}`).toBe(`${AUTH}/steam/sign-in`);
		expect(next.searchParams.get("callbackURL")).toBe("/after");
		expect(next.searchParams.get("errorCallbackURL")).toBe(errorCallbackURL);
		expect(next.searchParams.get("canonical")).toBe("1");

		// The browser follows it: now on the canonical host (as the web app's
		// /api rewrite reports it), so the state cookie lands where Steam returns.
		const start = await startVia(next.host, next.searchParams.toString());
		expect(start.status).toBe(302);
		const steamUrl = new URL(start.headers.get("location") ?? "");
		expect(steamUrl.origin + steamUrl.pathname).toBe(STEAM_OPENID_ENDPOINT);
		const returnTo = steamUrl.searchParams.get("openid.return_to") ?? "";
		expect(returnTo.startsWith(`${AUTH}/steam/callback?state=`)).toBe(true);
		const cookie = (start.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
		const state = new URL(returnTo).searchParams.get("state") ?? "";
		const res = await callback({ cookie, returnTo, state });
		expect(res.status).toBe(302);
		expect(res.headers.get("location")).toBe("/after");
		expect(res.headers.get("set-cookie") ?? "").toContain("hype.session_token");
	});

	test("the same hostname on another port goes straight to Steam", async () => {
		const res = await startVia("localhost:3001", "callbackURL=%2Fafter");
		expect(res.status).toBe(302);
		expect(res.headers.get("location") ?? "").toStartWith(
			STEAM_OPENID_ENDPOINT
		);
		expect(res.headers.get("set-cookie") ?? "").toContain("steam_state");
	});

	test("a proxy that keeps reporting another host cannot loop the browser", async () => {
		const res = await startVia(OTHER_HOST, "callbackURL=%2Fafter&canonical=1");
		expect(res.status).toBe(302);
		expect(res.headers.get("location") ?? "").toStartWith(
			STEAM_OPENID_ENDPOINT
		);
	});

	test("the JSON entry point hands back the canonical sign-in URL", async () => {
		const res = await auth.handler(
			new Request(`${AUTH}/sign-in/steam`, {
				body: JSON.stringify({ callbackURL: "/after" }),
				headers: {
					"content-type": "application/json",
					origin: BASE,
					"x-forwarded-host": OTHER_HOST,
				},
				method: "POST",
			})
		);
		expect(res.status).toBe(200);
		const body = (await res.json()) as { url: string };
		expect(body.url).toBe(
			`${AUTH}/steam/sign-in?callbackURL=%2Fafter&canonical=1`
		);
	});
});

describe("sign-in errors land on a page that shows them", () => {
	test("a callback without its state cookie goes to /login", async () => {
		const s = await begin("/after");
		const res = await callback(s, {}, "");
		const location = new URL(res.headers.get("location") ?? "", BASE);
		expect(location.pathname).toBe("/login");
		expect(location.searchParams.get("error")).toBe("steam_state_mismatch");
	});

	test("the web's errorCallbackURL keeps where the player was going", async () => {
		const res0 = await auth.handler(
			new Request(
				`${AUTH}/steam/sign-in?${new URLSearchParams({
					callbackURL: "/after",
					errorCallbackURL: "/login?callbackURL=%2Fafter",
				})}`,
				{ headers: { origin: BASE } }
			)
		);
		const returnTo =
			new URL(res0.headers.get("location") ?? "").searchParams.get(
				"openid.return_to"
			) ?? "";
		const cookie = (res0.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
		const state = new URL(returnTo).searchParams.get("state") ?? "";
		steamVerdict = "is_valid:false";
		const res = await callback({ cookie, returnTo, state });
		expect(res.headers.get("location")).toBe(
			"/login?callbackURL=%2Fafter&error=steam_verification_failed"
		);
	});
});
