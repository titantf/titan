import { resolveClientIp } from "@hype/contracts/client-ip";
import { acceptRequestId, REQUEST_ID_HEADER } from "@hype/contracts/request-id";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { ENV } from "@/env";
import { buildCsp } from "@/lib/csp";
import {
	MAINTENANCE_API_BODY,
	MAINTENANCE_HTML,
	MAINTENANCE_RETRY_AFTER,
	maintenanceAction,
	maintenanceConfig,
} from "@/lib/maintenance";

const isDev = process.env.NODE_ENV !== "production";

/**
 * The request id for this hop: the client's `X-Request-Id` only when it is a
 * short opaque token (else a fresh one). Pages forward it to the API from
 * `serverFetch`; `/api/*` passes it on to the API server.
 */
function requestIdOf(request: NextRequest): string {
	return acceptRequestId(request.headers.get(REQUEST_ID_HEADER)).id;
}

/** API: request id + start time for evlog, passed on to the API server. */
function apiRequest(request: NextRequest, requestId: string) {
	const headers = new Headers(request.headers);
	headers.set(REQUEST_ID_HEADER, requestId);
	headers.set("x-evlog-start", String(Date.now()));
	const response = NextResponse.next({ request: { headers } });
	response.headers.set(REQUEST_ID_HEADER, requestId);
	return response;
}

const PREFETCH_HEADER = "next-router-prefetch";

/** Next's own RSC prefetch of a route (`next-router-prefetch: 1`). */
const isRouterPrefetch = (request: NextRequest) =>
	request.headers.has(PREFETCH_HEADER);

/** Pages: per-request CSP nonce + request id. API: request id. Both: maintenance. */
export function proxy(request: NextRequest) {
	// Runtime values (process env), not ENV: see maintenanceConfig.
	const switchState = maintenanceConfig();
	const requestId = requestIdOf(request);
	const maintenance = maintenanceAction({
		allowIps: switchState.allowIps,
		enabled: switchState.enabled,
		ip: switchState.enabled
			? resolveClientIp(request.headers, null, {
					header: ENV.CLIENT_IP_HEADER,
					hops: ENV.TRUSTED_PROXY_HOPS,
				})
			: null,
		pathname: request.nextUrl.pathname,
	});
	if (maintenance === "api") {
		return NextResponse.json(MAINTENANCE_API_BODY, {
			headers: {
				"Cache-Control": "no-store",
				"Retry-After": MAINTENANCE_RETRY_AFTER,
			},
			status: 503,
		});
	}
	if (request.nextUrl.pathname.startsWith("/api/")) {
		return apiRequest(request, requestId);
	}
	if (maintenance === "page" && isRouterPrefetch(request)) {
		// A prefetch must not render the live page around the switch.
		return new NextResponse(null, {
			headers: {
				"Cache-Control": "no-store",
				"Retry-After": MAINTENANCE_RETRY_AFTER,
				[REQUEST_ID_HEADER]: requestId,
			},
			status: 503,
		});
	}
	if (isRouterPrefetch(request)) {
		// Next's RSC prefetches carry no HTML, so no nonce/CSP (a nonce would
		// also make every prefetched segment dynamic).
		return NextResponse.next();
	}
	const nonce = btoa(crypto.randomUUID());
	const csp = buildCsp(nonce, { dev: isDev });
	const headers = new Headers(request.headers);
	headers.set("x-nonce", nonce);
	// The requested page, for server-side sign-in redirects that should come
	// back here (always overwritten: never trust a client-sent value).
	headers.set(
		"x-request-path",
		`${request.nextUrl.pathname}${request.nextUrl.search}`
	);
	headers.set("Content-Security-Policy", csp);
	headers.set(REQUEST_ID_HEADER, requestId);
	if (maintenance === "page") {
		return new NextResponse(MAINTENANCE_HTML, {
			headers: {
				"Cache-Control": "no-store",
				"Content-Security-Policy": csp,
				"Content-Type": "text/html; charset=utf-8",
				"Retry-After": MAINTENANCE_RETRY_AFTER,
				[REQUEST_ID_HEADER]: requestId,
			},
			status: 503,
		});
	}
	const response = NextResponse.next({ request: { headers } });
	response.headers.set("Content-Security-Policy", csp);
	response.headers.set(REQUEST_ID_HEADER, requestId);
	return response;
}

export const config = {
	matcher: [
		"/api/:path*",
		// Every page request, Next's RSC prefetches included: a matcher with
		// a `missing` next-router-prefetch condition skipped the maintenance switch for
		// any request carrying that header, which then rendered the live page
		// (200, no CSP) during a cutover. Prefetches get no nonce (see proxy()).
		"/((?!_next/static|_next/image|assets/|favicon.ico|robots.txt|sitemap.xml|healthz|readyz).*)",
	],
};
