import { PAGE_RENDER_HEADER } from "@hype/contracts/client";
import { resolveClientIp } from "@hype/contracts/client-ip";
import { findPublicRead } from "@hype/contracts/public-reads";
import {
	isLongRead,
	LONG_READ_LIMIT_MS,
	PAGE_READ_LIMIT_MS,
} from "@hype/contracts/read-limits";
import { REQUEST_ID_HEADER, subRequestId } from "@hype/contracts/request-id";
import type { Route } from "next";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";

import { ENV } from "@/env";

import {
	ApiError,
	parseApiResponse,
	type Query,
	withQuery,
} from "@/lib/api-client";
import { needsFullSignIn } from "@/lib/full-sign-in";
import { asAgeRequired, needsAgeAnswer } from "./age-required";
import { asApiDown } from "./api-down";
import {
	answerWithin,
	asNewRequest,
	isRepeatable,
	throughRestart,
} from "./api-restart";
import { BANNED_PATH, isBannedError } from "./ban-lockout";
import { freshInstead } from "./outdated-read";
import { isMalformedRef, orNotFound, orNull } from "./page-read";

export { ApiError } from "@/lib/api-client";
export { isMalformedRef } from "./page-read";

const TRAILING_SLASH = /\/$/;

/**
 * The one way the server reaches the API: `fetch` + `parseApiResponse`.
 * Reads first wait out a restart (lib/api-restart.ts), each try with a time
 * limit, so a page never hangs on an API that says nothing; then every "API is
 * down" failure (no connection, a DNS failure, a timeout or
 * abort, a gateway 502/503/504) is turned into an ApiUnavailableError by the
 * shared detector (lib/api-down.ts). Its fixed digest lets the error
 * boundary show the API-down screen instead of a ref.
 */
async function readApi<T>(
	path: string,
	init: RequestInit,
	/** A better answer than this one, when there is one. */
	instead: (res: Response, url: string) => Promise<Response> = async (res) =>
		res
): Promise<T> {
	const base = ENV.SERVER_URL.replace(TRAILING_SLASH, "");
	const url = `${base}${path}`;
	const send = (again = false) => fetch(url, again ? asNewRequest(init) : init);
	const limit = isLongRead(path) ? LONG_READ_LIMIT_MS : PAGE_READ_LIMIT_MS;
	const read = (again: boolean) => answerWithin(send(again), limit);
	try {
		// Reads wait out an API restart (a deploy); writes are never sent twice.
		const res = await (isRepeatable(init) ? throughRestart(read) : send());
		return await parseApiResponse<T>(await instead(res, url));
	} catch (error) {
		throw asApiDown(error, path.split("?")[0]);
	}
}

/**
 * Server-side (RSC / route handlers / server actions) read of the Hono API.
 * Forwards the incoming cookie header so the user's session applies.
 */
async function serverFetch<T>(path: string, init?: RequestInit): Promise<T> {
	const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
	const forwarded = new Headers(init?.headers);
	const cookie = cookieStore.toString();
	if (cookie) {
		forwarded.set("cookie", cookie);
		forwarded.set(PAGE_RENDER_HEADER, "1");
	}
	// Forward only the client IP derived with the same trusted-proxy rule the
	// API uses, never the raw (client-controlled) X-Forwarded-For chain.
	const ip = resolveClientIp(headerStore, null, {
		header: ENV.CLIENT_IP_HEADER,
		hops: ENV.TRUSTED_PROXY_HOPS,
	});
	if (ip) {
		forwarded.set("x-forwarded-for", ip);
	}
	forwarded.set("accept", "application/json");
	// Correlate the API's event with the page render: `<page id>.<call>`.
	forwarded.set(
		REQUEST_ID_HEADER,
		subRequestId(headerStore.get(REQUEST_ID_HEADER))
	);
	try {
		return await readApi<T>(path, {
			cache: "no-store",
			...init,
			headers: forwarded,
		});
	} catch (error) {
		// A banned account (#835) is sent to the ban page, not an error page.
		if (isBannedError(error)) {
			redirect(BANNED_PATH as Route);
		}
		throw asAgeRequired(error);
	}
}

/**
 * GET a public, viewer-independent endpoint (one the API itself marks
 * cacheable with `cacheFor(c, seconds)`; listed in `@hype/contracts/
 * public-reads`). No cookies or client IP are forwarded, so Next's data cache
 * shares one response across requests for `revalidate` seconds (default: the
 * registry's value) instead of calling the API on every render. Never use it
 * for responses that depend on the viewer. A copy long past that time is not
 * shown (lib/outdated-read.ts).
 */
export async function apiGetPublic<T>(
	path: string,
	query: Query = {},
	{ revalidate }: { revalidate?: number } = {}
): Promise<T> {
	const seconds = revalidate ?? findPublicRead(path)?.revalidate;
	if (seconds === undefined) {
		throw new Error(
			`apiGetPublic(${path}): not in PUBLIC_READS; pass { revalidate } or register it`
		);
	}
	return await readApi<T>(
		withQuery(path, query),
		{
			headers: { accept: "application/json" },
			next: { revalidate: seconds },
		},
		(res, url) => freshInstead(res, url, seconds)
	);
}

/**
 * One API call per distinct GET path per render: `generateMetadata` and the
 * page (and sibling components) asking for the same resource share the
 * response. Next's own fetch memoization cannot do this here because every
 * call carries a fresh sub-request id header. Outside a React render (route
 * handlers, server actions) `cache` does not memoize.
 */
const cachedGet = cache((pathWithQuery: string) =>
	serverFetch<unknown>(pathWithQuery)
);

/** GET JSON from the API (throws ApiError on non-2xx). */
export async function apiGet<T>(
	path: string,
	query?: Query,
	init?: RequestInit
): Promise<T> {
	if (init) {
		return serverFetch<T>(withQuery(path, query), init);
	}
	return (await cachedGet(withQuery(path, query))) as T;
}

/** Like apiGet but returns null for 401/403/404 and a malformed id (400). */
export const apiGetOrNull = <T>(path: string, query?: Query) =>
	orNull(apiGet<T>(path, query));

/** `apiGetPublic` returning null for 401/403/404 and a malformed id (400). */
export const apiGetPublicOrNull = <T>(path: string, query?: Query) =>
	orNull(apiGetPublic<T>(path, query));

/**
 * `apiGetPublic` for page data: 401/403/404 (a FEATURE_OFF 404 included) and
 * a malformed id → `notFound()`.
 */
export const apiGetPublicForPage = <T>(path: string, query?: Query) =>
	orNotFound(apiGetPublic<T>(path, query));

/**
 * GET for page data: 401 → redirect to /login (back to `callbackURL`),
 * 403/404 and a malformed id (400 `VALIDATION_ERROR`) → `notFound()`
 * (rendered inside the site shell). A 403 the normal Steam sign-in lifts (in
 * game, #1561) or the 16+ answer (#3455) reaches the boundary, which offers
 * it. Other errors
 * bubble to the nearest error boundary. Use this in server pages instead of
 * letting an ApiError surface as a generic 500.
 */
export async function apiGetForPage<T>(
	path: string,
	query?: Query,
	{ callbackURL }: { callbackURL?: string } = {}
): Promise<T> {
	try {
		return await apiGet<T>(path, query);
	} catch (error) {
		if (
			error instanceof ApiError &&
			!(needsFullSignIn(error) || needsAgeAnswer(error))
		) {
			if (error.status === 401) {
				redirect(
					`/login?callbackURL=${encodeURIComponent(callbackURL ?? "/")}` as Route
				);
			}
			if (
				error.status === 403 ||
				error.status === 404 ||
				isMalformedRef(error)
			) {
				notFound();
			}
		}
		throw error;
	}
}
