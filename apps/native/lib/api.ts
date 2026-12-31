import { CLIENT_HEADER, clientHeaderValue } from "@hype/contracts/client";
import {
	CLIENT_ERRORS_PATH,
	fetchWithTimeout,
} from "@hype/contracts/http-client";
import Constants from "expo-constants";
import { Platform } from "react-native";

import { avatarSource, itemSource, resolveAssetUrl } from "@/lib/assets";
import { appOrigin, recheckSession, sessionCookie } from "@/lib/auth-client";
import { clientErrorReport, createReportGate } from "@/lib/client-errors";
import {
	type ApiRequestOptions,
	buildInit,
	buildUrl,
	parseResponse,
	type QueryValue,
	requestTimeoutMs,
} from "@/lib/request";
import { ENV } from "@/src/env";

export { newIdempotencyKey } from "@hype/contracts/idempotency";
export {
	ApiError,
	failureText,
	isNotFound,
	isUnauthorized,
} from "@/lib/request";

/** This build's version (`expo.version` in app.json). */
export const APP_VERSION = Constants.expoConfig?.version ?? "0.0.0";

/** Sent on every API request so the server can tell builds apart. */
const CLIENT_HEADERS = {
	[CLIENT_HEADER]: clientHeaderValue("native", APP_VERSION),
};

/** Absolute API URL for `/api/...` with optional query params. */
export const apiUrl = (path: string, query?: Record<string, QueryValue>) =>
	buildUrl(ENV.EXPO_PUBLIC_SERVER_URL, path, query);

/**
 * Session headers of a native request: the stored Better Auth cookie and the
 * `expo-origin` header the server's CSRF middleware trusts for non-GET
 * requests. Empty on web, where the browser's cookie jar is used.
 */
export async function sessionHeaders(): Promise<Record<string, string>> {
	if (Platform.OS === "web") {
		return {};
	}
	const cookie = await sessionCookie();
	return cookie
		? { cookie, "expo-origin": appOrigin }
		: { "expo-origin": appOrigin };
}

/** Client-version and session headers for a request made outside `apiFetch` (the live stream). */
export const clientSessionHeaders = async (): Promise<
	Record<string, string>
> => ({ ...CLIENT_HEADERS, ...(await sessionHeaders()) });

/**
 * `fetch` that carries the Better Auth session: the stored cookie (native)
 * or the browser's cookie jar (web), see {@link sessionHeaders}.
 */
export const authedFetch = async (
	input: RequestInfo | URL,
	init?: RequestInit
): Promise<Response> => {
	const headers = new Headers(init?.headers);
	const session = await sessionHeaders();
	for (const [name, value] of Object.entries(session)) {
		headers.set(name, value);
	}
	return fetch(input, {
		...init,
		credentials: Platform.OS === "web" ? "include" : "omit",
		headers,
	});
};

/**
 * Typed JSON request against the Hono API. Mutations carry a fresh
 * `Idempotency-Key`; pass `idempotencyKey` (created once with
 * `newIdempotencyKey()`) to retry the same logical attempt safely.
 */
export async function apiFetch<T>(
	path: string,
	options: ApiRequestOptions = {}
): Promise<T> {
	const init = buildInit(options, CLIENT_HEADERS);
	const res = await fetchWithTimeout(
		authedFetch,
		apiUrl(path, options.query),
		init,
		requestTimeoutMs(init.method)
	);
	recheckSession(res.status);
	return parseResponse<T>(res);
}

/** Resolve site-relative asset paths (`/assets/...`) against the web origin. */
export const assetUrl = (path: string | null | undefined): string | null =>
	resolveAssetUrl(path, ENV.EXPO_PUBLIC_SITE_URL);

/** A player's picture for a place `size` points wide. */
export const avatarArt = (uri: string | null | undefined, size: number) =>
	avatarSource(uri, size, ENV.EXPO_PUBLIC_SITE_URL);

/** Item art (stored legacy path or `/assets/…` URL) for a place `size` points wide. */
export const itemArt = (image: string | null | undefined, size: number) =>
	itemSource(image, size, ENV.EXPO_PUBLIC_SITE_URL);

/** Absolute URL of a page on the website. */
export const siteUrl = (path: string): string =>
	new URL(path, ENV.EXPO_PUBLIC_SITE_URL).toString();

const reportGate = createReportGate();

/**
 * Report a crash caught by the root error boundary. Best effort: never
 * throws, once per error, a few per app session.
 */
export function reportClientError(error: Error, route?: string): void {
	if (!reportGate(error)) {
		return;
	}
	apiFetch(CLIENT_ERRORS_PATH, {
		body: clientErrorReport(error, APP_VERSION, route),
		idempotencyKey: false,
		method: "POST",
	}).catch(() => undefined);
}
