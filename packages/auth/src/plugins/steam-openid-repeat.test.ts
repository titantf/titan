// bun test packages/auth/src/plugins/steam-openid-repeat.test.ts
// A Steam callback that carries an openid.* field more than once must never
// sign anyone in. The attack: sign in to Steam as yourself, then add another
// player's claimed_id and identity to the return address. The stub Steam here
// vouches for the attacker's genuine assertion whenever it is anywhere in the
// body, which is the most forgiving a real provider could be.
import { describe, expect, test } from "bun:test";

import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";

import { STEAM_OPENID_ENDPOINT, steam } from "./steam";

const BASE = "http://localhost:3000";
const ATTACKER = "76561198000000001";
const VICTIM = "76561198000000002";
const SIGNED =
	"signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle";

const idUrl = (steamId: string) =>
	`https://steamcommunity.com/openid/id/${steamId}`;

interface Row {
	[key: string]: unknown;
}

function createHarness() {
	const db: Record<"account" | "session" | "user" | "verification", Row[]> = {
		account: [],
		session: [],
		user: [],
		verification: [],
	};
	const steamBodies: URLSearchParams[] = [];
	const stubSteam = ((_input: unknown, init?: RequestInit) => {
		const body = new URLSearchParams(String(init?.body ?? ""));
		steamBodies.push(body);
		const genuine =
			body.getAll("openid.claimed_id").includes(idUrl(ATTACKER)) &&
			body.getAll("openid.identity").includes(idUrl(ATTACKER));
		return Promise.resolve(
			new Response(`ns:http://specs.openid.net/auth/2.0\nis_valid:${genuine}\n`)
		);
	}) as unknown as typeof fetch;
	const auth = betterAuth({
		baseURL: BASE,
		database: memoryAdapter(db),
		plugins: [steam({ fetch: stubSteam })],
		secret: "test-secret-test-secret-test-secret",
		user: {
			additionalFields: {
				steamId: { input: false, required: false, type: "string" },
			},
		},
	});
	return { auth, db, steamBodies };
}

type Harness = ReturnType<typeof createHarness>;

/** Steam's genuine answer for the attacker's own account, as a raw query. */
function genuineAssertion(returnTo: string): string {
	return new URLSearchParams({
		"openid.assoc_handle": "1234567890",
		"openid.claimed_id": idUrl(ATTACKER),
		"openid.identity": idUrl(ATTACKER),
		"openid.mode": "id_res",
		"openid.ns": "http://specs.openid.net/auth/2.0",
		"openid.op_endpoint": STEAM_OPENID_ENDPOINT,
		"openid.response_nonce": "2026-12-07T00:00:00Zabc",
		"openid.return_to": returnTo,
		"openid.sig": "c2ln",
		"openid.signed": SIGNED,
	}).toString();
}

/** The victim's SteamID under the given (already encoded) key names. */
const victimPair = (claimedKey: string, identityKey: string) =>
	`${claimedKey}=${encodeURIComponent(idUrl(VICTIM))}&${identityKey}=${encodeURIComponent(idUrl(VICTIM))}`;

/**
 * Starts a sign-in, then calls the callback with a hand-built query, so the
 * order and the spelling of every key are exactly what the test wrote.
 */
async function callbackWith(
	harness: Harness,
	build: (genuine: string) => string
): Promise<Response> {
	const start = await harness.auth.handler(
		new Request(`${BASE}/api/auth/steam/sign-in?callbackURL=%2Fafter`)
	);
	expect(start.status).toBe(302);
	const steamUrl = new URL(start.headers.get("location") ?? "");
	const returnTo = steamUrl.searchParams.get("openid.return_to") ?? "";
	expect(returnTo).toContain("/api/auth/steam/callback?state=");
	const cookie = start.headers
		.getSetCookie()
		.map((c) => c.split(";")[0])
		.join("; ");
	return harness.auth.handler(
		new Request(`${returnTo}&${build(genuineAssertion(returnTo))}`, {
			headers: { cookie },
		})
	);
}

function expectRefused(harness: Harness, res: Response) {
	expect(res.status).toBe(302);
	const location = new URL(res.headers.get("location") ?? "", BASE);
	expect(location.searchParams.get("error")).toBe("steam_verification_failed");
	expect(res.headers.getSetCookie().join("; ")).not.toContain("session_token");
	expect(harness.db.session).toHaveLength(0);
	expect(harness.db.user).toHaveLength(0);
	expect(harness.db.account).toHaveLength(0);
	// Refused on our side: Steam is never asked about a doubled field.
	expect(harness.steamBodies).toHaveLength(0);
}

describe("steam callback with repeated openid parameters", () => {
	test("a genuine callback signs in the account Steam verified", async () => {
		const harness = createHarness();
		const res = await callbackWith(harness, (genuine) => genuine);
		expect(res.status).toBe(302);
		const location = new URL(res.headers.get("location") ?? "", BASE);
		expect(location.searchParams.get("error")).toBeNull();
		expect(harness.db.account).toHaveLength(1);
		expect(harness.db.account[0]?.accountId).toBe(ATTACKER);
		expect(harness.db.session).toHaveLength(1);
		// Steam saw each field once, and the SteamID it verified is the one
		// that was signed in.
		expect(harness.steamBodies).toHaveLength(1);
		const body = harness.steamBodies[0] as URLSearchParams;
		expect(body.getAll("openid.claimed_id")).toEqual([idUrl(ATTACKER)]);
		expect(body.getAll("openid.identity")).toEqual([idUrl(ATTACKER)]);
		expect(body.getAll("openid.mode")).toEqual(["check_authentication"]);
		expect(body.has("state")).toBe(false);
	});

	test("another SteamID BEFORE the genuine values is refused", async () => {
		const harness = createHarness();
		const res = await callbackWith(
			harness,
			(genuine) =>
				`${victimPair("openid.claimed_id", "openid.identity")}&${genuine}`
		);
		expectRefused(harness, res);
	});

	test("another SteamID AFTER the genuine values is refused", async () => {
		const harness = createHarness();
		const res = await callbackWith(
			harness,
			(genuine) =>
				`${genuine}&${victimPair("openid.claimed_id", "openid.identity")}`
		);
		expectRefused(harness, res);
	});

	// One extra parameter per case, tried before and after the genuine values.
	const extras: [string, string][] = [
		[
			"both keys with an encoded dot",
			victimPair("openid%2Eclaimed_id", "openid%2Eidentity"),
		],
		["claimed_id alone", victimPair("openid.claimed_id", "openid.claimed_id")],
		["identity alone", victimPair("openid.identity", "openid.identity")],
		[
			"a key in another case",
			victimPair("OpenID.claimed_id", "OpenID.identity"),
		],
		[
			"a key with an underscore",
			victimPair("openid_claimed_id", "openid_identity"),
		],
		[
			"a key with an extra dot",
			victimPair("openid.claimed.id", "openid.identity.x"),
		],
		[
			"a key with brackets",
			victimPair("openid.claimed_id%5B%5D", "openid.identity%5B%5D"),
		],
	];

	test.each(extras)(
		"%s BEFORE the genuine values is refused",
		async (_name, extra) => {
			const harness = createHarness();
			const res = await callbackWith(
				harness,
				(genuine) => `${extra}&${genuine}`
			);
			expectRefused(harness, res);
		}
	);

	test.each(extras)(
		"%s AFTER the genuine values is refused",
		async (_name, extra) => {
			const harness = createHarness();
			const res = await callbackWith(
				harness,
				(genuine) => `${genuine}&${extra}`
			);
			expectRefused(harness, res);
		}
	);
});
