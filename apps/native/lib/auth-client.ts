import {
	expoClient,
	getSetCookie,
	storageAdapter,
} from "@better-auth/expo/client";
import { CLIENT_HEADER, clientHeaderValue } from "@hype/contracts/client";
import { fetchWithTimeout } from "@hype/contracts/http-client";
import type {
	SteamCodeExchangeRequest,
	SteamCodeExchangeResponse,
} from "@hype/contracts/push";
import { createAuthClient } from "better-auth/react";
import Constants from "expo-constants";
import * as Crypto from "expo-crypto";
import * as Linking from "expo-linking";
import * as SecureStore from "expo-secure-store";
import * as WebBrowser from "expo-web-browser";
import { Platform } from "react-native";

import {
	challengeFor,
	parseAuthCallback,
	signInUrl,
	verifierFromBytes,
} from "@/lib/pkce";
import { createSessionRecheck } from "@/lib/session-recheck";
import { createOwedSignOuts, signOutSettled } from "@/lib/sign-out-owed";
import { ENV } from "@/src/env";

const SCHEME = (Constants.expoConfig?.scheme as string | undefined) ?? "hype";
/** Must match `advanced.cookiePrefix` in packages/auth. */
const COOKIE_PREFIX = "hype";
/** SecureStore key the Expo client keeps its cookie jar under. */
const COOKIE_STORE_KEY = `${SCHEME}_cookie`;
/** SecureStore key of the sessions signed out here but not with the server. */
const OWED_SIGN_OUTS_KEY = `${SCHEME}_owed_sign_outs`;
const OWED_SIGN_OUT_TIMEOUT_MS = 10_000;
const APP_VERSION = Constants.expoConfig?.version ?? "0.0.0";

export const authClient = createAuthClient({
	baseURL: ENV.EXPO_PUBLIC_SERVER_URL,
	plugins: [
		expoClient({
			cookiePrefix: COOKIE_PREFIX,
			scheme: SCHEME,
			storage: SecureStore,
			storagePrefix: SCHEME,
		}),
	],
});

const cookieStore = storageAdapter(SecureStore);

/** Origin header value the server's CSRF check accepts from the app. */
export const appOrigin = Linking.createURL("", { scheme: SCHEME });

export type SteamSignInResult = { ok: true } | { ok: false; reason: string };

/** `POST /api/auth/steam/exchange` failure (always 401 `INVALID_CODE` from the server). */
export class SignInExchangeError extends Error {
	readonly code: string;
	readonly status: number;
	constructor(status: number, code: string, message: string) {
		super(message);
		this.name = "SignInExchangeError";
		this.status = status;
		this.code = code;
	}
}

const sha256 = (bytes: Uint8Array) =>
	Crypto.digest(
		Crypto.CryptoDigestAlgorithm.SHA256,
		new Uint8Array(bytes) as Uint8Array<ArrayBuffer>
	);

/**
 * Redeem the one-time code for the session (≤ 60 s, single use, bound to our
 * verifier). The session comes back in the body only — never in a URL.
 */
async function exchangeCode(
	code: string,
	codeVerifier: string
): Promise<SteamCodeExchangeResponse> {
	const body: SteamCodeExchangeRequest = { code, codeVerifier };
	const res = await fetch(
		new URL("/api/auth/steam/exchange", ENV.EXPO_PUBLIC_SERVER_URL).toString(),
		{
			body: JSON.stringify(body),
			credentials: "omit",
			headers: {
				accept: "application/json",
				"content-type": "application/json",
				"expo-origin": appOrigin,
				[CLIENT_HEADER]: clientHeaderValue("native", APP_VERSION),
			},
			method: "POST",
		}
	);
	const json = (await res.json().catch(() => null)) as
		| (Partial<SteamCodeExchangeResponse> & {
				code?: string;
				error?: { code?: string; message?: string };
				message?: string;
		  })
		| null;
	if (!(res.ok && json?.setCookie)) {
		// Better Auth answers `{ code, message }`; tolerate the API error shape too.
		throw new SignInExchangeError(
			res.status,
			json?.code ?? json?.error?.code ?? "INVALID_CODE",
			json?.message ?? json?.error?.message ?? "Sign-in failed"
		);
	}
	return json as SteamCodeExchangeResponse;
}

/** Store the session cookie exactly like `@better-auth/expo` does, then refresh `useSession()`. */
async function storeSession(setCookie: string): Promise<void> {
	const previous = await cookieStore.getItemAsync(COOKIE_STORE_KEY);
	await cookieStore.setItemAsync(
		COOKIE_STORE_KEY,
		getSetCookie(setCookie, previous ?? undefined)
	);
	authClient.$store.notify("$sessionSignal");
}

/**
 * Sign in with Steam (native: PKCE, RFC 7636 / RFC 8252).
 *
 * 1. make a verifier (32 random bytes → 43 base64url chars) and its S256
 *    challenge;
 * 2. open `${SITE}/api/auth/steam/sign-in?callbackURL=hype://auth&codeChallenge=…`
 *    in an auth session browser;
 * 3. after Steam, the user confirms on our page ("Continue") and the browser
 *    returns to `hype://auth?code=…` (or `?error=…`, e.g. `access_denied`);
 * 4. `POST /api/auth/steam/exchange { code, codeVerifier }` → the session
 *    `Set-Cookie` line, stored in SecureStore for `useSession()` / `apiFetch`.
 *
 * On web the callback is an http(s) URL, so the browser keeps the cookie
 * itself and no code exchange happens.
 */
export async function signInWithSteam(): Promise<SteamSignInResult> {
	if (Platform.OS === "web") {
		const callbackURL = Linking.createURL("");
		const url = new URL("/api/auth/steam/sign-in", ENV.EXPO_PUBLIC_SITE_URL);
		url.searchParams.set("callbackURL", callbackURL);
		const result = await WebBrowser.openAuthSessionAsync(
			url.toString(),
			callbackURL
		);
		if (result.type !== "success") {
			return { ok: false, reason: "cancelled" };
		}
		authClient.$store.notify("$sessionSignal");
		return { ok: true };
	}

	// `hype://auth` in store builds, `exp://…/--/auth` in Expo Go.
	const callbackURL = Linking.createURL("auth", { scheme: SCHEME });
	const verifier = verifierFromBytes(Crypto.getRandomBytes(32));
	const challenge = await challengeFor(verifier, sha256);

	if (Platform.OS === "android") {
		try {
			WebBrowser.dismissAuthSession();
		} catch {
			// nothing open
		}
	}
	const result = await WebBrowser.openAuthSessionAsync(
		signInUrl(ENV.EXPO_PUBLIC_SITE_URL, callbackURL, challenge),
		callbackURL
	);
	if (result.type !== "success") {
		return { ok: false, reason: "cancelled" };
	}
	const callback = parseAuthCallback(result.url);
	if (callback.type === "error") {
		return { ok: false, reason: callback.error };
	}
	try {
		const session = await exchangeCode(callback.code, verifier);
		await storeSession(session.setCookie);
	} catch (error) {
		if (error instanceof SignInExchangeError) {
			return { ok: false, reason: error.code.toLowerCase() };
		}
		throw error;
	}
	return { ok: true };
}

/** `Cookie` header value for the stored session ("" when signed out / on web). */
export function sessionCookie(): Promise<string> {
	if (Platform.OS === "web") {
		return Promise.resolve("");
	}
	return authClient.getCookie();
}

/** Sessions this phone signed out of while the server could not be told. */
export const owedSignOuts = createOwedSignOuts({
	read: () =>
		Platform.OS === "web"
			? Promise.resolve(null)
			: SecureStore.getItemAsync(OWED_SIGN_OUTS_KEY),
	write: (value) =>
		Platform.OS === "web"
			? Promise.resolve()
			: SecureStore.setItemAsync(OWED_SIGN_OUTS_KEY, value),
});

/** Tell the server about them: at start, when back online, before a push registration. */
export const finishOwedSignOuts = (): Promise<void> =>
	owedSignOuts.finish(async (cookie) => {
		const res = await fetchWithTimeout(
			fetch,
			new URL("/api/auth/sign-out", ENV.EXPO_PUBLIC_SERVER_URL).toString(),
			{
				body: "{}",
				credentials: "omit",
				headers: {
					"content-type": "application/json",
					cookie,
					"expo-origin": appOrigin,
					[CLIENT_HEADER]: clientHeaderValue("native", APP_VERSION),
				},
				method: "POST",
			},
			OWED_SIGN_OUT_TIMEOUT_MS
		);
		return signOutSettled(res.status);
	});

/** Call with the status of every API answer: a 401 loads the session again. */
export const recheckSession = createSessionRecheck({
	check: () => authClient.$store.notify("$sessionSignal"),
	signedIn: () => Boolean(authClient.$store.atoms.session?.get()?.data),
});
