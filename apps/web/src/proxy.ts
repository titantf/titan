import { resolveClientIp } from "@hype/contracts/client-ip";
import {
	asksIngame,
	INGAME_COOKIE,
	INGAME_COOKIE_SECONDS,
	INGAME_HEADER,
	INGAME_PARAM,
	isIngame,
} from "@hype/contracts/ingame";
import { readablePath } from "@hype/contracts/readable-path";
import { acceptRequestId, REQUEST_ID_HEADER } from "@hype/contracts/request-id";
import { type NextRequest, NextResponse } from "next/server";

import { needsFullPage } from "@/components/site/route-dialog/routes";
import { ENV } from "@/env";
import { API_DOWN_API_BODY } from "@/lib/api-down";
import {
	API_DOWN_RECHECK_MS,
	apiDownTitle,
	backLine,
	detailLine,
	retryAfterSeconds,
	sgtTime,
	upcomingTime,
} from "@/lib/api-down-copy";
import {
	API_WATCH_DEFAULTS,
	API_WATCH_PROBE_TIMEOUT_MS,
	createApiWatch,
} from "@/lib/api-watch";
import { cleanAddress } from "@/lib/clean-addresses";
import {
	CRAWL_RETRY_SECONDS,
	createCrawlLimit,
	isOldChromeGuest,
} from "@/lib/crawl-limit";
import { buildCsp } from "@/lib/csp";
import { checkApiReady } from "@/lib/health";
import { iconCacheControl } from "@/lib/icon-cache";
import {
	MAINTENANCE_API_BODY,
	MAINTENANCE_PATH,
	MAINTENANCE_RETRY_AFTER,
	maintenanceAction,
	maintenanceConfig,
	maintenancePageHtml,
} from "@/lib/maintenance";
import { maintenanceStatus } from "@/lib/maintenance-status";
import { createNetworkLimit } from "@/lib/network-limit";
import { createProfileLine, takesTurns } from "@/lib/profile-line";
import { isPublicFile } from "@/lib/public-file";
import { startQuietTurn } from "@/lib/quiet-turn";
import { hasSessionCookie } from "@/lib/session-cookie";
import { statusPageHtml } from "@/lib/status-html";

const isDev = process.env.NODE_ENV !== "production";

const HAS_HTTPS = ENV.NEXT_PUBLIC_APP_URL.startsWith("https:");

/** The page the game servers open when a player joins (app/(ingame)/welcome). */
const JOIN_PAGE = "/welcome";

/** The page that plays an ad for gems (#678): its policy lets ad hosts in. */
const ADS_PAGE = "/bank/ads";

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

/**
 * An old address that chose its page in the query, sent on for good (#1637),
 * or one with a percent code that is no text, which Next cannot open (#2996).
 * Not while the site is closed: the closed page answers at every address.
 */
function movedPage(
	{ method, nextUrl, url }: NextRequest,
	maintenance: string,
	apiDown: boolean
) {
	const read =
		maintenance === "pass" &&
		!apiDown &&
		(method === "GET" || method === "HEAD");
	const { pathname, search } = nextUrl;
	const to = read
		? (readablePath(pathname) ?? cleanAddress(pathname, search))
		: null;
	return to ? NextResponse.redirect(new URL(to, url), 308) : null;
}

const PREFETCH_HEADER = "next-router-prefetch";

/** Next's own RSC prefetch of a route (`next-router-prefetch: 1`). */
const isRouterPrefetch = (request: NextRequest) =>
	request.headers.has(PREFETCH_HEADER);

/** The page a link was followed on; Next opens a dialog over it by this header. */
const FROM_HEADER = "next-url";

/** Takes the header off where the full page comes next (route-dialog/routes.ts). */
function openFullPage(headers: Headers, to: string): boolean {
	const from = headers.get(FROM_HEADER);
	if (from === null || !needsFullPage(from, to)) {
		return false;
	}
	headers.delete(FROM_HEADER);
	return true;
}

function prefetched(request: NextRequest) {
	const headers = new Headers(request.headers);
	return openFullPage(headers, request.nextUrl.pathname)
		? NextResponse.next({ request: { headers } })
		: NextResponse.next();
}

/**
 * Is the API down? (lib/api-watch.ts: background probes of its /readyz, never
 * a wait while it is up; lib/health.ts names a failure with the shared
 * detector.) One watch per web process.
 */
const apiWatch = createApiWatch(
	() => checkApiReady(ENV.SERVER_URL, fetch, API_WATCH_PROBE_TIMEOUT_MS),
	Date.now,
	API_WATCH_DEFAULTS,
	(line) => console.warn(line)
);

/** Crawlers open pages at a fixed pace (#1467, #2032). */
const crawlLimit = createCrawlLimit((line) => console.warn(line));
/** And so do the signed-out visitors of one busy network together (#2032). */
const networkLimit = createNetworkLimit((line) => console.warn(line));
/** Many signed-out visits to profiles at the same moment take turns (#2032). */
const profileLine = createProfileLine((line) => console.warn(line));
/** One by one, and not while this process is busy with other answers (#2032). */
const quietTurn = startQuietTurn((line) => console.warn(line));

const clientIp = (request: NextRequest) =>
	resolveClientIp(request.headers, null, {
		header: ENV.CLIENT_IP_HEADER,
		hops: ENV.TRUSTED_PROXY_HOPS,
	});

/** What a person who lands on the 429 page reads. */
const TOO_MANY = {
	chrome: {
		detail: "Update Chrome or sign in, and every page opens again.",
		title: "Too many visits from old versions of Chrome.",
	},
	network: {
		detail: "Sign in, and every page opens again.",
		title: "Too many visits from your network.",
	},
} as const;

/**
 * 429 for a page over the pace. A person on an old Chrome or a busy network can
 * land here too, so a page load says what to do; prefetches and page data get
 * no body, and neither does a crawler that names itself (`copy` null).
 */
function tooManyPages(
	request: NextRequest,
	requestId: string,
	copy: (typeof TOO_MANY)[keyof typeof TOO_MANY] | null
) {
	const headers = {
		"Cache-Control": "no-store",
		"Retry-After": String(CRAWL_RETRY_SECONDS),
		[REQUEST_ID_HEADER]: requestId,
	};
	if (!copy || request.headers.has("rsc") || isRouterPrefetch(request)) {
		return new NextResponse(null, { headers, status: 429 });
	}
	const nonce = btoa(crypto.randomUUID());
	return new NextResponse(
		statusPageHtml({
			action: { href: "/login", label: "Sign in" },
			description: "Or try again in a minute.",
			detail: copy.detail,
			nonce,
			title: copy.title,
		}),
		{
			headers: {
				...headers,
				"Content-Security-Policy": buildCsp(nonce, {
					dev: isDev,
					https: HAS_HTTPS,
				}),
				"Content-Type": "text/html; charset=utf-8",
			},
			status: 429,
		}
	);
}

/**
 * The 429 answer when this visit is over the pace, else null. The pace is of
 * pages: one page shows up to a hundred pictures, which would use it up.
 */
function overPace(request: NextRequest, requestId: string) {
	if (isPublicFile(request.nextUrl.pathname)) {
		return null;
	}
	const agent = request.headers.get("user-agent");
	const visit = {
		pathname: request.nextUrl.pathname,
		signedIn: hasSessionCookie(request.cookies),
	};
	const oldChrome = isOldChromeGuest(agent, visit);
	const prefetch = isRouterPrefetch(request);
	// A prefetch is only a head start: the click itself still opens the page.
	if (prefetch ? oldChrome : crawlLimit.refuses(agent, visit)) {
		return tooManyPages(request, requestId, oldChrome ? TOO_MANY.chrome : null);
	}
	const busyNetwork = networkLimit.refuses({
		...visit,
		address: clientIp(request),
		agent,
		prefetch,
	});
	return busyNetwork
		? tooManyPages(request, requestId, TOO_MANY.network)
		: null;
}

/** Waits for this visit's turn. A click inside the site (`rsc`) never waits. */
async function takeTurn(request: NextRequest) {
	if (request.headers.has("rsc") || isRouterPrefetch(request)) {
		return;
	}
	const visit = {
		agent: request.headers.get("user-agent"),
		pathname: request.nextUrl.pathname,
		signedIn: hasSessionCookie(request.cookies),
	};
	if (!takesTurns(visit)) {
		return;
	}
	const wait = profileLine.waitOf(visit);
	if (wait > 0) {
		await new Promise((resolve) => setTimeout(resolve, wait));
	}
	await quietTurn.turn();
}

/** Headers every 503 status answer carries: never cached, never indexed. */
const STATUS_HEADERS = {
	"Cache-Control": "no-store",
	"X-Robots-Tag": "noindex",
} as const;

/** 503 headers of the API-down state (Retry-After until the status time, else 120 s). */
const apiDownHeaders = (requestId: string, until: string | null) => ({
	...STATUS_HEADERS,
	"Retry-After": String(retryAfterSeconds(until)),
	[REQUEST_ID_HEADER]: requestId,
});

/**
 * The API-down page (503): "titan.tf is importing data." and what that means
 * when a planned stop is set (status file or MAINTENANCE_ETA), else
 * "titan.tf is updating."; always where to follow along (Discord, Steam);
 * re-checks `/readyz` every 30 s and reloads itself when the API is back.
 */
function apiDownPage(csp: string, nonce: string, requestId: string) {
	const status = maintenanceStatus();
	const at = upcomingTime(status.until);
	const sgt = sgtTime(status.until);
	const html = statusPageHtml({
		description: backLine(status.until),
		detail: detailLine(status),
		recheck: {
			everySeconds: API_DOWN_RECHECK_MS / 1000,
			nonce,
			time: at && sgt ? { iso: at.toISOString(), sgt } : null,
		},
		title: apiDownTitle(status),
	});
	return new NextResponse(html, {
		headers: {
			...apiDownHeaders(requestId, status.until),
			"Content-Security-Policy": csp,
			"Content-Type": "text/html; charset=utf-8",
		},
		status: 503,
	});
}

/**
 * The policy Next reads its scripts' nonce from. Null (the game's join page):
 * its scripts get no nonce, so the browser skips them and only the layout's
 * theme script (x-nonce) runs. Never what the client sent.
 */
function setRequestPolicy(headers: Headers, csp: string | null) {
	if (csp) {
		headers.set("Content-Security-Policy", csp);
	} else {
		headers.delete("Content-Security-Policy");
	}
}

/** For the root layout. Always overwritten: never trust a client-sent value. */
function markIngame(headers: Headers, ingame: boolean) {
	if (ingame) {
		headers.set(INGAME_HEADER, "1");
	} else {
		headers.delete(INGAME_HEADER);
	}
}

/**
 * Pages: per-request CSP nonce + request id. API: request id. Both: the
 * maintenance switch, then the API-down state (manual maintenance wins).
 * App icons: only their cache header.
 */
export async function proxy(request: NextRequest) {
	// App icons: a year for the hashed head links, an hour for the bare paths
	// (lib/icon-cache.ts). Static files, so no maintenance or API-down answer.
	const iconCache = iconCacheControl(
		request.nextUrl.pathname,
		request.nextUrl.searchParams
	);
	if (iconCache) {
		const response = NextResponse.next();
		response.headers.set("Cache-Control", iconCache);
		return response;
	}
	// Runtime values (process env), not ENV: see maintenanceConfig.
	const switchState = maintenanceConfig();
	const requestId = requestIdOf(request);
	const maintenance = maintenanceAction({
		allowIps: switchState.allowIps,
		enabled: switchState.enabled,
		ip: switchState.enabled ? clientIp(request) : null,
		pathname: request.nextUrl.pathname,
	});
	if (maintenance === "api") {
		return NextResponse.json(MAINTENANCE_API_BODY, {
			headers: {
				...STATUS_HEADERS,
				"Retry-After": MAINTENANCE_RETRY_AFTER,
			},
			status: 503,
		});
	}
	// While the API is down: every page and /api/* answer 503 (/maintenance
	// stays the manual switch's page).
	const apiDown =
		maintenance === "pass" &&
		request.nextUrl.pathname !== MAINTENANCE_PATH &&
		(await apiWatch.isDown());
	const { pathname } = request.nextUrl;
	if (pathname === "/api" || pathname.startsWith("/api/")) {
		return apiDown
			? NextResponse.json(API_DOWN_API_BODY, {
					headers: apiDownHeaders(requestId, maintenanceStatus().until),
					status: 503,
				})
			: apiRequest(request, requestId);
	}
	if (maintenance === "page" && isRouterPrefetch(request)) {
		// A prefetch must not render the live page around the switch.
		return new NextResponse(null, {
			headers: {
				...STATUS_HEADERS,
				"Retry-After": MAINTENANCE_RETRY_AFTER,
				[REQUEST_ID_HEADER]: requestId,
			},
			status: 503,
		});
	}
	if (apiDown && isRouterPrefetch(request)) {
		return new NextResponse(null, {
			headers: apiDownHeaders(requestId, maintenanceStatus().until),
			status: 503,
		});
	}
	const moved = movedPage(request, maintenance, apiDown);
	if (moved) {
		return moved;
	}
	const refused = overPace(request, requestId);
	if (refused) {
		return refused;
	}
	if (isRouterPrefetch(request)) {
		// Next's RSC prefetches carry no HTML, so no nonce/CSP (a nonce would
		// also make every prefetched segment dynamic).
		return prefetched(request);
	}
	// The game's MOTD panel (@hype/contracts/ingame).
	const ingameParam = request.nextUrl.searchParams.get(INGAME_PARAM);
	const ingame = isIngame({
		cookie: request.cookies.get(INGAME_COOKIE)?.value,
		param: ingameParam,
		userAgent: request.headers.get("user-agent"),
	});
	// The join page is plain HTML and links, so in the panel it goes out without
	// the site's scripts (18 files, 237 KB on every join and map change, #1262).
	const plainHtml = !isDev && ingame && pathname === JOIN_PAGE;
	const nonce = btoa(crypto.randomUUID());
	const csp = buildCsp(nonce, {
		ads: pathname === ADS_PAGE,
		dev: isDev,
		https: HAS_HTTPS,
		ownScripts: !plainHtml,
	});
	const headers = new Headers(request.headers);
	headers.set("x-nonce", nonce);
	openFullPage(headers, pathname);
	// The requested page, for server-side sign-in redirects that should come
	// back here (always overwritten: never trust a client-sent value).
	headers.set(
		"x-request-path",
		`${request.nextUrl.pathname}${request.nextUrl.search}`
	);
	setRequestPolicy(headers, plainHtml ? null : csp);
	headers.set(REQUEST_ID_HEADER, requestId);
	markIngame(headers, ingame);
	if (maintenance === "page") {
		// Names the import when the cutover's status file is set (the same
		// file the API-down page reads), else the plain maintenance copy.
		return new NextResponse(
			maintenancePageHtml(maintenanceStatus(), { nonce }),
			{
				headers: {
					...STATUS_HEADERS,
					"Content-Security-Policy": csp,
					"Content-Type": "text/html; charset=utf-8",
					"Retry-After": MAINTENANCE_RETRY_AFTER,
					[REQUEST_ID_HEADER]: requestId,
				},
				status: 503,
			}
		);
	}
	if (apiDown) {
		return apiDownPage(csp, nonce, requestId);
	}
	await takeTurn(request);
	const response = NextResponse.next({ request: { headers } });
	response.headers.set("Content-Security-Policy", csp);
	response.headers.set(REQUEST_ID_HEADER, requestId);
	if (asksIngame(ingameParam)) {
		// `?ingame=1`: the pages opened from this one keep the panel look.
		response.cookies.set(INGAME_COOKIE, "1", {
			maxAge: INGAME_COOKIE_SECONDS,
			path: "/",
			sameSite: "lax",
		});
	}
	return response;
}

export const config = {
	matcher: [
		"/api/:path*",
		// Every page request, Next's RSC prefetches included: a matcher with
		// a `missing` next-router-prefetch condition skipped the maintenance switch for
		// any request carrying that header, which then rendered the live page
		// (200, no CSP) during a cutover. Prefetches get no nonce (see proxy()).
		"/((?!_next/static|_next/image|assets/|img/|manifest.webmanifest|sw.js|offline.html|ads.txt|robots.txt|sitemap.xml|healthz|readyz).*)",
	],
};
