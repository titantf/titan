// bun test packages/auth/src/plugins
// How an app's Steam sign-in ends in the browser (#832): Cancel on the confirm
// page, a failed Steam check and a ban all end on our own page, which hands
// the result on to the app. In-memory Better Auth, Steam's check faked.
import { describe, expect, test } from "bun:test";

import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { APIError } from "better-auth/api";
import { admin } from "better-auth/plugins/admin";

import { verifyBanToken } from "../lib/ban-token";

import {
	nativeRedirectGuard,
	pkceChallenge,
	STEAM_OPENID_ENDPOINT,
	type SteamPluginOptions,
	steam,
} from "./steam";

const BASE = "http://localhost:3000";
const SECRET = "test-secret-test-secret-test-secret";
const STEAM_ID = "76561198000000001";
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const DESKTOP_CALLBACK = "titan-desktop://auth?state=0123456789abcdef";
const CODE_RE = /^[A-Za-z0-9]{48}$/;
const CONTINUE_LINK_RE = /<a class="go" href="([^"]+)"/;
const CANCEL_LINK_RE = /<a class="no" href="([^"]+)"/;
const BAN_LINK_RE = /<a class="go" href="([^"]+)"/;
const REFRESH_RE = /<meta http-equiv="refresh" content="1;url=([^"]+)">/;

const steamSays = (valid: boolean) =>
	(async () =>
		new Response(
			`ns:http://specs.openid.net/auth/2.0\nis_valid:${valid}\n`
		)) as unknown as typeof fetch;

function createTestAuth(options: SteamPluginOptions = {}) {
	return betterAuth({
		baseURL: BASE,
		database: memoryAdapter({
			account: [],
			session: [],
			user: [],
			verification: [],
		}),
		plugins: [
			admin(),
			steam({ fetch: steamSays(true), ...options }),
			nativeRedirectGuard(),
		],
		secret: SECRET,
		trustedOrigins: ["titan-desktop://auth", "hype://"],
		user: {
			additionalFields: {
				steamId: { input: false, required: false, type: "string" },
			},
		},
	});
}

type Auth = ReturnType<typeof createTestAuth>;

const cookiesOf = (res: Response) =>
	res.headers
		.getSetCookie()
		.map((c) => c.split(";")[0])
		.join("; ");

/** sign-in, Steam, callback; returns the callback's response. */
async function signIn(auth: Auth, query: Record<string, string>) {
	const start = await auth.handler(
		new Request(`${BASE}/api/auth/steam/sign-in?${new URLSearchParams(query)}`)
	);
	if (start.status !== 302) {
		return start;
	}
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
	return auth.handler(
		new Request(callback.toString(), { headers: { cookie: cookiesOf(start) } })
	);
}

const exchange = (auth: Auth, code: string) =>
	auth.handler(
		new Request(`${BASE}/api/auth/steam/desktop/exchange`, {
			body: JSON.stringify({ code, codeVerifier: VERIFIER }),
			headers: {
				"content-type": "application/json",
				origin: "titan-desktop://auth",
			},
			method: "POST",
		})
	);

/** Both links of the confirmation page, unescaped. */
async function confirmLinks(res: Response) {
	expect(res.status).toBe(200);
	const html = await res.text();
	const read = (re: RegExp) =>
		(re.exec(html)?.[1] ?? "").replaceAll("&amp;", "&");
	return { cancel: read(CANCEL_LINK_RE), go: read(CONTINUE_LINK_RE) };
}

/** The app link a result page hands on by itself, unescaped. */
const refreshTarget = (html: string) =>
	(REFRESH_RE.exec(html)?.[1] ?? "").replaceAll("&amp;", "&");

describe("native sign-in endings (#832)", () => {
	const desktop = {
		callbackURL: DESKTOP_CALLBACK,
		codeChallenge: pkceChallenge(VERIFIER),
		codeChallengeMethod: "S256",
	};

	test("Cancel voids the code and ends on our page, which tells the app", async () => {
		const auth = createTestAuth();
		const links = await confirmLinks(await signIn(auth, desktop));
		expect(
			links.cancel.startsWith(`${BASE}/api/auth/steam/callback?cancel=`)
		).toBe(true);
		const res = await auth.handler(new Request(links.cancel));
		expect(res.status).toBe(200);
		expect(res.headers.get("content-type")).toContain("text/html");
		expect(res.headers.get("location")).toBeNull();
		const html = await res.text();
		expect(html).toContain("<h1>Sign-in cancelled</h1>");
		const told = new URL(refreshTarget(html));
		expect(told.protocol).toBe("titan-desktop:");
		expect(told.searchParams.get("state")).toBe("0123456789abcdef");
		expect(told.searchParams.get("error")).toBe("access_denied");
		expect(told.searchParams.get("code")).toBeNull();

		// The code from the same page no longer signs in.
		const code = new URL(links.go).searchParams.get("code") ?? "";
		expect(code).toMatch(CODE_RE);
		expect((await exchange(auth, code)).status).toBe(401);

		// Opened again, the link only says the sign-in has ended.
		const again = await (await auth.handler(new Request(links.cancel))).text();
		expect(again).toContain("<h1>This sign-in has ended</h1>");
		expect(again).not.toContain("titan-desktop:");
	});

	test("a made-up cancel link changes nothing", async () => {
		const auth = createTestAuth();
		const links = await confirmLinks(await signIn(auth, desktop));
		const pages = await Promise.all(
			["x", "A".repeat(48), "<b>"].map(async (cancel) => {
				const res = await auth.handler(
					new Request(
						`${BASE}/api/auth/steam/callback?${new URLSearchParams({ cancel })}`
					)
				);
				return { html: await res.text(), status: res.status };
			})
		);
		for (const page of pages) {
			expect(page.status).toBe(200);
			expect(page.html).toContain("<h1>This sign-in has ended</h1>");
		}
		const code = new URL(links.go).searchParams.get("code") ?? "";
		expect((await exchange(auth, code)).status).toBe(200);
	});

	test("a failed Steam check ends on our page, not on Steam's", async () => {
		const auth = createTestAuth({ fetch: steamSays(false) });
		const res = await signIn(auth, desktop);
		expect(res.status).toBe(200);
		expect(res.headers.get("location")).toBeNull();
		const html = await res.text();
		expect(html).toContain("<h1>Sign-in didn't finish</h1>");
		expect(html).toContain("Steam could not confirm this sign-in");
		const told = new URL(refreshTarget(html));
		expect(told.searchParams.get("error")).toBe("steam_verification_failed");
		expect(told.searchParams.get("state")).toBe("0123456789abcdef");
	});

	test("a moved account names the reason, not a fault of ours", async () => {
		const auth = createTestAuth({
			onSignIn: () => {
				throw APIError.from("FORBIDDEN", {
					code: "ACCOUNT_MOVED",
					message: "This account was moved to another Steam account.",
				});
			},
		});
		const html = await (await signIn(auth, desktop)).text();
		expect(html).toContain("<h1>This account was moved</h1>");
		expect(html).toContain("use that Steam account");
		expect(html).not.toContain("on our side");
		const told = new URL(refreshTarget(html));
		expect(told.searchParams.get("error")).toBe("account_moved");
	});

	test("the website still gets a plain redirect", async () => {
		const res = await signIn(createTestAuth({ fetch: steamSays(false) }), {
			callbackURL: "/",
		});
		expect(res.status).toBe(302);
		const location = new URL(res.headers.get("location") ?? "", BASE);
		expect(location.searchParams.get("error")).toBe(
			"steam_verification_failed"
		);
	});

	test("a banned launcher sign-in ends on our page with a link to the ban", async () => {
		const auth = createTestAuth({
			onSignIn: () => {
				throw APIError.from("FORBIDDEN", {
					code: "BANNED_USER",
					message: "You have been banned",
				});
			},
		});
		const res = await signIn(auth, {
			callbackURL: DESKTOP_CALLBACK,
			codeChallenge: pkceChallenge(VERIFIER),
			codeChallengeMethod: "S256",
		});
		expect(res.status).toBe(200);
		const html = await res.text();
		expect(html).toContain("<h1>This account is banned</h1>");
		const ban = BAN_LINK_RE.exec(html)?.[1] ?? "";
		const banURL = new URL(ban.replaceAll("&amp;", "&"));
		expect(banURL.origin).toBe(BASE);
		expect(banURL.pathname).toBe("/banned");
		expect(verifyBanToken(SECRET, banURL.searchParams.get("ban"))).toBe(
			STEAM_ID
		);
		const told = new URL(refreshTarget(html));
		expect(told.searchParams.get("error")).toBe("banned_user");
		expect(cookiesOf(res)).not.toContain("session_token=");
	});

	/** The server's own order: the sign-in copies the ban onto the user. */
	function createBannedAuth(banExpires: Date | null) {
		const auth: Auth = createTestAuth({
			onSignIn: ({ user }) => banUser(auth, user.id, banExpires),
		});
		return auth;
	}

	async function banUser(auth: Auth, userId: string, banExpires: Date | null) {
		const { internalAdapter } = await auth.$context;
		await internalAdapter.updateUser(userId, { banExpires, banned: true });
	}

	test("a banned player sees the ban in the browser, before any code", async () => {
		for (const banExpires of [null, new Date(Date.now() + 3_600_000)]) {
			for (const callbackURL of [DESKTOP_CALLBACK, "hype://auth"]) {
				// biome-ignore lint/performance/noAwaitInLoops: one sign-in after another
				const res = await signIn(createBannedAuth(banExpires), {
					...desktop,
					callbackURL,
				});
				const html = await res.text();
				expect(html).toContain("<h1>This account is banned</h1>");
				expect(html).toContain(`href="${BASE}/banned?ban=`);
				expect(html).toContain("error=banned_user");
				expect(html).not.toContain("code=");
			}
		}
	});

	test("a ban that has ended does not stop the sign-in", async () => {
		const auth = createBannedAuth(new Date(Date.now() - 1000));
		const links = await confirmLinks(await signIn(auth, desktop));
		const code = new URL(links.go).searchParams.get("code") ?? "";
		expect((await exchange(auth, code)).status).toBe(200);
	});

	test("a ban placed after the code was handed out still refuses it", async () => {
		const auth = createTestAuth();
		const links = await confirmLinks(await signIn(auth, desktop));
		const { adapter } = await auth.$context;
		const [user] = await adapter.findMany<{ id: string }>({ model: "user" });
		await banUser(auth, user?.id ?? "", null);
		const code = new URL(links.go).searchParams.get("code") ?? "";
		const res = await exchange(auth, code);
		expect(res.status).toBe(403);
		expect(await res.json()).toMatchObject({ code: "BANNED_USER" });
		expect(await adapter.findMany({ model: "session" })).toEqual([]);
	});
});
