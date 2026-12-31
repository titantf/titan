/**
 * Steam OpenID 2.0 sign-in for Better Auth.
 *
 * Flow:
 *  1. GET  /api/auth/steam/sign-in?callbackURL=/x   → 302 to Steam
 *     POST /api/auth/sign-in/steam {callbackURL}    → { url, redirect: true } (used by `authClient.signIn.steam`)
 *     A random `state` is stored in the verification table (with the callback
 *     URLs) and in a signed, httpOnly cookie that binds it to this browser
 *     (steam-state-cookie.ts).
 *     Started on another hostname than BETTER_AUTH_URL's, it first redirects
 *     there, where Steam returns (steam-canonical.ts).
 *  2. Steam redirects to GET /api/auth/steam/callback?state=…&openid.*
 *     We validate return_to / op_endpoint / claimed_id, verify the assertion
 *     directly with Steam (`check_authentication` must answer `is_valid:true`),
 *     find-or-create the user + `steam` account, create a session, set the
 *     cookie and redirect to the (trusted) callbackURL.
 *
 * Native apps (every custom-scheme callbackURL: `hype://auth` for the Expo
 * app, `titan-desktop://auth` for Titan Desktop, `exp://` in dev) must use a
 * PKCE code exchange (RFC 7636 / RFC 8252) and never receive the session in
 * the redirect URL — any app can register a custom scheme on Android:
 *  - sign-in carries `codeChallenge` (+ `codeChallengeMethod=S256`); a custom
 *    scheme or the portable launcher's loopback (steam-loopback.ts) without
 *    one is rejected with 400 CODE_CHALLENGE_REQUIRED;
 *  - the callback redirects to `callbackURL?code=<one-time code>` (60 s,
 *    single use, bound to the challenge) and sets no cookie;
 *  - POST /api/auth/steam/exchange {code, codeVerifier} returns the session
 *    in the JSON body (no Set-Cookie), only when S256(verifier) matches;
 *    POST /api/auth/steam/desktop/exchange is the same exchange answering
 *    with `Set-Cookie` (Titan Desktop reads the cookie pair).
 * Whoever else receives the deep link (another app claiming the scheme,
 * process lists, browser history) cannot use the code without the verifier.
 * PKCE only protects flows the real app started, though: an app that claims
 * the scheme can start its own flow with its own verifier (RFC 8252 §8.6).
 * So custom-scheme callbacks never redirect silently — the callback answers
 * with a confirmation page on our origin naming the account and the app, and
 * only the user's tap on "Continue" opens `callbackURL?code=…`. Claimed https
 * callbacks (App Links / Universal Links on a trusted origin) skip it.
 * The session itself is created only when a code is redeemed with the right
 * verifier, so an unredeemed or intercepted code leaves no credential behind.
 * `nativeRedirectGuard()` strips any `?cookie=` hand-off other plugins (e.g.
 * `@better-auth/expo` on OAuth callbacks) add to custom-scheme redirects.
 */

import type { BetterAuthPlugin } from "better-auth";
import {
	APIError,
	createAuthEndpoint,
	createAuthMiddleware,
} from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { generateRandomString, makeSignature } from "better-auth/crypto";
import { z } from "zod";

import { canonicalSignInUrl, SIGN_IN_PATH } from "./steam-canonical";
import {
	CALLBACK_PATH,
	handOffCode,
	parseStoredCode,
	verifyPkce,
} from "./steam-code";
import { isLoopbackCallback } from "./steam-loopback";
import {
	CODE_PREFIX,
	CODE_RE,
	cancelSignIn,
	isNativeCallback,
} from "./steam-native";
import {
	checkWithSteam,
	OPENID_NS,
	parseAssertion,
	STEAM_OPENID_ENDPOINT,
} from "./steam-openid";
import { readOpenIdFields } from "./steam-openid-fields";
import { lateReturn, rememberReturn } from "./steam-return";
import {
	createSteamSession,
	type MoveSession,
	refuseBanned,
	signInHere,
} from "./steam-session";
import {
	assertTrusted,
	type Ctx,
	consumeState,
	errorRedirect,
	STATE_PREFIX,
	type StoredState,
	signInFailedRedirect,
} from "./steam-state";
import {
	rememberState,
	STATE_TTL_SECONDS,
	takeState,
} from "./steam-state-cookie";
import {
	fetchPlayerSummary,
	findOrCreateSteamUser,
	type SteamUser,
} from "./steam-user";

export { pkceChallenge, verifyPkce } from "./steam-code";
export { STEAM_OPENID_ENDPOINT } from "./steam-openid";

const IDENTIFIER_SELECT = "http://specs.openid.net/auth/2.0/identifier_select";
const EXCHANGE_PATH = "/steam/exchange";
const DESKTOP_EXCHANGE_PATH = "/steam/desktop/exchange";
/** RFC 7636: S256(verifier) as base64url without padding. */
const CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;
const VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/;

export interface SteamPlayerSummary {
	avatarfull?: string;
	avatarmedium?: string;
	loccountrycode?: string;
	personaname?: string;
	profileurl?: string;
	steamid: string;
}

export interface SteamSignInEvent {
	/** This sign-in created the `steam` account row (see steam-user.ts). */
	firstSignIn: boolean;
	isNewUser: boolean;
	steamId: string;
	summary: SteamPlayerSummary | null;
	user: SteamUser;
}

export interface SteamPluginOptions {
	/** Steam Web API key. When set, persona name + avatar are fetched on sign-in. */
	apiKey?: string | undefined;
	/** Default redirect after sign-in when no callbackURL is given. Default "/". */
	defaultCallbackURL?: string;
	/**
	 * Where a callback without a usable state (missing or foreign cookie,
	 * expired or replayed state) lands with `?error=`. Default: `defaultCallbackURL`.
	 */
	defaultErrorCallbackURL?: string;
	/** Override for tests. */
	fetch?: typeof fetch;
	/** Called when a browser signs the same player in again (steam-session.ts). */
	moveSession?: MoveSession | undefined;
	/** Called after the user/account exist and before the session is created (e.g. upsert Profile). */
	onSignIn?: (event: SteamSignInEvent) => Promise<void> | void;
}

/** Body of `POST /api/auth/steam/exchange`. */
export interface SteamCodeExchangeResult {
	/** Session cookie name (`hype.session_token`, `__Secure-` prefixed over https). */
	cookieName: string;
	expiresAt: string;
	/** `Set-Cookie` line for the session (feed it to the Expo client's cookie jar). */
	setCookie: string;
	/** Signed session token: the session cookie's value. */
	token: string;
	user: {
		id: string;
		image: string | null;
		name: string;
		steamId: string | null;
	};
}

const signInQuerySchema = z.object({
	callbackURL: z.string().max(2048).optional(),
	/** Set by the hop to BETTER_AUTH_URL's host (steam-canonical.ts). */
	canonical: z.literal("1").optional(),
	codeChallenge: z.string().regex(CHALLENGE_RE).optional(),
	codeChallengeMethod: z.literal("S256").optional(),
	errorCallbackURL: z.string().max(2048).optional(),
});

const exchangeBodySchema = z.object({
	code: z.string().regex(CODE_RE),
	codeVerifier: z.string().regex(VERIFIER_RE),
});

export const steam = (options: SteamPluginOptions = {}) => {
	// Looked up at each call: a test may put its own Steam in place later (#3214).
	const doFetch =
		options.fetch ??
		(((input, init) => globalThis.fetch(input, init)) as typeof fetch);
	const defaultCallbackURL = options.defaultCallbackURL ?? "/";
	const defaultErrorURL = options.defaultErrorCallbackURL ?? defaultCallbackURL;

	/** Persist state and build the Steam login URL. */
	const begin = async (
		ctx: Ctx,
		input: z.infer<typeof signInQuerySchema>
	): Promise<string> => {
		const callbackURL = input.callbackURL || defaultCallbackURL;
		const errorCallbackURL = input.errorCallbackURL || callbackURL;
		assertTrusted(ctx, callbackURL, "callbackURL");
		assertTrusted(ctx, errorCallbackURL, "errorCallbackURL");
		// A loopback error URL needs it too: any local app may hold that port.
		const needsChallenge =
			isNativeCallback(callbackURL) || isLoopbackCallback(errorCallbackURL);
		if (
			needsChallenge &&
			!(input.codeChallenge && input.codeChallengeMethod === "S256")
		) {
			throw APIError.from("BAD_REQUEST", {
				code: "CODE_CHALLENGE_REQUIRED",
				message: "This callback requires a PKCE code challenge (S256)",
			});
		}

		const state = generateRandomString(32, "a-z", "A-Z", "0-9");
		const stored: StoredState = {
			callbackURL,
			errorCallbackURL,
			...(input.codeChallenge ? { codeChallenge: input.codeChallenge } : {}),
		};
		await ctx.context.internalAdapter.createVerificationValue({
			expiresAt: new Date(Date.now() + STATE_TTL_SECONDS * 1000),
			identifier: `${STATE_PREFIX}${state}`,
			value: JSON.stringify(stored),
		});
		await rememberState(ctx, state);
		await rememberReturn(ctx, {
			errorPage: errorCallbackURL,
			page: callbackURL,
		});

		const url = new URL(STEAM_OPENID_ENDPOINT);
		url.searchParams.set("openid.ns", OPENID_NS);
		url.searchParams.set("openid.mode", "checkid_setup");
		url.searchParams.set(
			"openid.return_to",
			`${ctx.context.baseURL}${CALLBACK_PATH}?state=${state}`
		);
		url.searchParams.set("openid.realm", new URL(ctx.context.baseURL).origin);
		url.searchParams.set("openid.identity", IDENTIFIER_SELECT);
		url.searchParams.set("openid.claimed_id", IDENTIFIER_SELECT);
		return url.toString();
	};

	/** Verify the callback and sign the user in; returns the redirect target. */
	const complete = async (ctx: Ctx, requestUrl: string) => {
		const params = new URL(requestUrl).searchParams;
		const state = params.get("state") ?? "";
		if (!(await takeState(ctx, state))) {
			return lateReturn(ctx, defaultErrorURL, "steam_state_mismatch");
		}
		const stored = await consumeState(ctx, state);
		if (!stored) {
			return lateReturn(ctx, defaultErrorURL, "steam_state_expired");
		}
		const expectedReturnTo = `${ctx.context.baseURL}${CALLBACK_PATH}?state=${state}`;
		// One read of the openid.* fields feeds both the local checks and the
		// body Steam verifies; a repeated or look-alike key refuses the callback.
		const openId = readOpenIdFields(params);
		if (!openId.ok) {
			ctx.context.logger.warn(
				`steam callback refused: ${openId.reason} openid parameter`
			);
		}
		const steamId = openId.ok
			? parseAssertion(openId.fields, expectedReturnTo)
			: null;
		if (
			!(openId.ok && steamId && (await checkWithSteam(openId.fields, doFetch)))
		) {
			ctx.context.logger.warn(
				"steam callback refused: steam_verification_failed"
			);
			return errorRedirect(
				ctx,
				stored.errorCallbackURL,
				"steam_verification_failed"
			);
		}
		try {
			const summary = options.apiKey
				? await fetchPlayerSummary(options.apiKey, steamId, doFetch)
				: null;
			const found = await findOrCreateSteamUser(ctx, steamId, summary);
			const { user } = found;
			await options.onSignIn?.({ ...found, steamId, summary });
			if (stored.codeChallenge) {
				await refuseBanned(ctx, user.id);
				return await handOffCode(ctx, {
					codeChallenge: stored.codeChallenge,
					steamId,
					stored,
					user,
				});
			}
			await signInHere(ctx, user.id, steamId, options.moveSession);
		} catch (error) {
			ctx.context.logger.error("Steam sign-in failed", error);
			return signInFailedRedirect(ctx, stored.errorCallbackURL, steamId, error);
		}
		return ctx.redirect(stored.callbackURL);
	};

	/**
	 * Consume a one-time code and check its PKCE verifier; only then create
	 * the session (session hooks run here, and the ban is checked again).
	 */
	const redeemCode = async (
		ctx: Ctx,
		body: z.infer<typeof exchangeBodySchema>
	) => {
		const invalid = () =>
			APIError.from("UNAUTHORIZED", {
				code: "INVALID_CODE",
				message: "Invalid or expired sign-in code",
			});
		const verification =
			await ctx.context.internalAdapter.consumeVerificationValue(
				`${CODE_PREFIX}${body.code}`
			);
		if (!verification) {
			throw invalid();
		}
		const stored = parseStoredCode(verification.value);
		if (!stored) {
			throw invalid();
		}
		if (!verifyPkce(body.codeVerifier, stored.codeChallenge)) {
			// Wrong verifier: the code is burnt (consumed above); no session exists.
			throw invalid();
		}
		const user = (await ctx.context.internalAdapter.findUserById(
			stored.userId
		)) as SteamUser | null;
		if (user?.steamId !== stored.steamId) {
			throw invalid();
		}
		const signedIn = await createSteamSession(ctx, user.id, stored.steamId);
		if (!signedIn) {
			throw invalid();
		}
		return signedIn;
	};

	return {
		endpoints: {
			/**
			 * Native code exchange (Expo app): `{code, codeVerifier}` → the
			 * session in the JSON body, never in `Set-Cookie` or a URL. `token`
			 * is the signed session cookie value; `setCookie` is the same as a
			 * `Set-Cookie` header line for `@better-auth/expo`'s cookie jar.
			 */
			steamCodeExchange: createAuthEndpoint(
				EXCHANGE_PATH,
				{ body: exchangeBodySchema, method: "POST" },
				async (ctx) => {
					const { session, user } = await redeemCode(ctx, ctx.body);
					const cookie = ctx.context.authCookies.sessionToken;
					const signature = await makeSignature(
						session.token,
						ctx.context.secret
					);
					const token = encodeURIComponent(`${session.token}.${signature}`);
					const maxAge = Math.max(
						0,
						Math.floor(
							(new Date(session.expiresAt).getTime() - Date.now()) / 1000
						)
					);
					const attributes = [
						`Max-Age=${maxAge}`,
						"Path=/",
						"HttpOnly",
						cookie.attributes.secure ? "Secure" : null,
						"SameSite=Lax",
					].filter(Boolean);
					ctx.setHeader("cache-control", "no-store");
					ctx.setHeader("pragma", "no-cache");
					const result: SteamCodeExchangeResult = {
						cookieName: cookie.name,
						expiresAt: new Date(session.expiresAt).toISOString(),
						setCookie: [`${cookie.name}=${token}`, ...attributes].join("; "),
						token,
						user: {
							id: user.id,
							image: user.image ?? null,
							name: user.name,
							steamId:
								typeof (user as SteamUser).steamId === "string"
									? ((user as SteamUser).steamId as string)
									: null,
						},
					};
					return ctx.json(result);
				}
			),
			/**
			 * Desktop code exchange (Titan Desktop): same as `/steam/exchange`
			 * but answers with the session cookie in `Set-Cookie`.
			 */
			steamDesktopExchange: createAuthEndpoint(
				DESKTOP_EXCHANGE_PATH,
				{ body: exchangeBodySchema, method: "POST" },
				async (ctx) => {
					const found = await redeemCode(ctx, ctx.body);
					ctx.setHeader("cache-control", "no-store");
					await setSessionCookie(ctx, {
						session: found.session,
						user: found.user,
					});
					return ctx.json({ ok: true });
				}
			),
			/** JSON entry point used by `authClient.signIn.steam()`. */
			signInSteam: createAuthEndpoint(
				"/sign-in/steam",
				{ body: signInQuerySchema, method: "POST" },
				async (ctx) => {
					const url =
						canonicalSignInUrl(ctx, ctx.body) ?? (await begin(ctx, ctx.body));
					return ctx.json({ redirect: true, url });
				}
			),
			/** Steam's return_to target. */
			steamCallback: createAuthEndpoint(
				CALLBACK_PATH,
				{ method: "GET", requireRequest: true },
				async (ctx) => {
					if (!ctx.request) {
						throw APIError.from("BAD_REQUEST", {
							code: "REQUEST_REQUIRED",
							message: "Request required",
						});
					}
					const cancel = new URL(ctx.request.url).searchParams.get("cancel");
					const result =
						cancel === null
							? await complete(ctx, ctx.request.url)
							: await cancelSignIn(ctx, cancel);
					if (result instanceof Response) {
						return result;
					}
					throw result;
				}
			),
			/** Browser navigation entry point: 302 to Steam. */
			steamSignInRedirect: createAuthEndpoint(
				SIGN_IN_PATH,
				{ method: "GET", query: signInQuerySchema },
				async (ctx) => {
					const url =
						canonicalSignInUrl(ctx, ctx.query) ?? (await begin(ctx, ctx.query));
					throw ctx.redirect(url);
				}
			),
		},
		id: "steam",
	} satisfies BetterAuthPlugin;
};

/**
 * Must be the LAST plugin: removes a `?cookie=` session hand-off from any
 * redirect to a custom scheme (`@better-auth/expo` appends one on OAuth
 * callbacks). Native apps sign in through the PKCE code exchange instead.
 */
export const nativeRedirectGuard = () =>
	({
		hooks: {
			after: [
				{
					// biome-ignore lint/suspicious/useAwait: createAuthMiddleware expects an async handler
					handler: createAuthMiddleware(async (ctx) => {
						const location = ctx.context.responseHeaders?.get("location");
						if (!(location && isNativeCallback(location))) {
							return;
						}
						let target: URL;
						try {
							target = new URL(location);
						} catch {
							return;
						}
						if (!target.searchParams.has("cookie")) {
							return;
						}
						target.searchParams.delete("cookie");
						ctx.setHeader("location", target.toString());
					}),
					matcher: () => true,
				},
			],
		},
		id: "native-redirect-guard",
	}) satisfies BetterAuthPlugin;
