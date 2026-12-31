/**
 * evlog configuration shared by the server and its tests: redaction on top of
 * evlog's built-ins (which mask emails, IPv4, cards, JWTs, bearer tokens and
 * `*token`/`*secret` keys) and client IP truncation.
 */
import { IDEMPOTENCY_HEADER, IDEMPOTENT_REPLAY_HEADER } from "@hype/contracts";
import { CLIENT_HEADER, parseClientHeader } from "@hype/contracts/client";
import { acceptRequestId, REQUEST_ID_HEADER } from "@hype/contracts/request-id";
import type { RedactConfig } from "evlog";
import { type EvlogHonoOptions, evlog } from "evlog/hono";
import type { Context, MiddlewareHandler } from "hono";

import { routePattern } from "./request-context";
import { markRequestLogFinished } from "./request-log";

/** IPv6 addresses (full, compressed and IPv4-mapped forms). */
const IPV6 =
	/(?<![\w:.])(?:(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}|(?:[0-9a-f]{1,4}:){1,7}:(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,6})?|::(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{1,4}|::(?:ffff:)?\d{1,3}(?:\.\d{1,3}){3})(?![\w:])/gi;

/**
 * Credentials in query strings: Steam trade URL tokens, API keys, OAuth codes.
 * Also their URL-encoded form (`%3Fcode%3D…%26state%3D…`), as in the sign-in
 * bounce `/login?callbackURL=/api/auth/callback/discord?code=…` (#786).
 */
const QUERY_SECRET =
	/((?:[?&]|%3F|%26)(?:access_token|api_?key|code|key|password|secret|sig|signature|state|token)(?:=|%3D))(?:(?!%26)[^&\s"'#])+/gi;

const QUERY_SECRET_ONE = new RegExp(QUERY_SECRET.source, "i");

/** The one-time MOTD sign-in token in the landing path (`/public/motd/<token>`). */
const MOTD_PATH_TOKEN = /(\/public\/motd\/)[^/?#\s"']+/g;

const MOTD_PATH_TOKEN_ONE = new RegExp(MOTD_PATH_TOKEN.source);

const IPV4_ADDRESS = /^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/i;

/** `2001:db8:85a3::8a2e:370:7334` → `2001:db8:85a3::/48`. */
export function truncateIp(ip: string): string {
	const value = ip.trim();
	const v4 = IPV4_ADDRESS.exec(value);
	if (v4) {
		return `${v4[1]}.${v4[2]}.${v4[3]}.0/24`;
	}
	if (value.includes(":")) {
		const [head = ""] = value.split("::");
		const groups = head.split(":").filter(Boolean).slice(0, 3);
		while (groups.length < 3) {
			groups.push("0");
		}
		return `${groups.join(":")}::/48`;
	}
	return "unknown";
}

function maskMatch(matched: unknown): string {
	const text = String(matched);
	const motd = MOTD_PATH_TOKEN_ONE.exec(text);
	if (motd?.[1]) {
		return `${motd[1]}[REDACTED]`;
	}
	const secret = QUERY_SECRET_ONE.exec(text);
	if (secret?.[1]) {
		return `${secret[1]}[REDACTED]`;
	}
	return text.includes(":") ? truncateIp(text) : "[REDACTED]";
}

/**
 * Production redaction: evlog's built-ins plus IPv6 addresses (truncated to
 * /48), query-string credentials (`?key=…`, `&token=…`) and the MOTD
 * sign-in token in `/public/motd/<token>`.
 */
export const REDACT_CONFIG: RedactConfig = {
	patterns: [IPV6, QUERY_SECRET, MOTD_PATH_TOKEN],
	replacement: (matched) => maskMatch(matched),
};

/** What the client says it is: `{ app, version }` from `X-Hype-Client`, else the raw value (truncated). */
function clientOf(c: Context) {
	const raw = c.req.header(CLIENT_HEADER);
	if (!raw) {
		return;
	}
	return parseClientHeader(raw) ?? { raw: raw.slice(0, 64) };
}

/**
 * The route of the log line. Better Auth answers its own paths behind one
 * wildcard mount, which `routePattern` takes for middleware: without a name
 * the sign-ins were the nameless requests of the slow list (#1459).
 */
const loggedRoute = (c: Context) =>
	routePattern(c) ??
	(c.req.path.startsWith("/api/auth/") ? "/api/auth/*" : undefined);

/**
 * Error JSON bodies get the request id (`error.requestId`), so a user can
 * quote it. Only small JSON error bodies are rewritten.
 */
async function withRequestIdInError(res: Response, requestId: string) {
	if (
		res.status < 400 ||
		!res.headers.get("content-type")?.includes("application/json")
	) {
		return null;
	}
	const body = (await res
		.clone()
		.json()
		.catch(() => null)) as { error?: unknown } | null;
	const error = body?.error;
	if (
		!error ||
		typeof error !== "object" ||
		Array.isArray(error) ||
		"requestId" in error
	) {
		return null;
	}
	(error as { requestId?: string }).requestId = requestId;
	const headers = new Headers(res.headers);
	headers.delete("content-length");
	return new Response(JSON.stringify(body), {
		headers,
		status: res.status,
		statusText: res.statusText,
	});
}

/**
 * The request's wide event (evlog), with correlation and context:
 * - `requestId` is the client's `X-Request-Id` when it is a short opaque token
 *   (else a fresh id; the rejected value is kept as `clientRequestId`). It is
 *   echoed as `X-Request-Id` on every response and added to error bodies.
 * - `route` (the registered pattern, ids not inlined), `client` (`X-Hype-Client`)
 *   and `idempotency` (`{ keyed, replayed }`) are set on every event; the user
 *   id/role come from `sessionMiddleware`, staff actions from the staff audit
 *   trail, wallet changes as `economy`.
 */
export function requestEvents(options: EvlogHonoOptions): MiddlewareHandler {
	return async (c, next) => {
		const { id, rejected } = acceptRequestId(c.req.header(REQUEST_ID_HEADER));
		const middleware = evlog({ ...options, requestId: id } as EvlogHonoOptions);
		await middleware(c, async () => {
			const log = c.get("log");
			if (rejected) {
				log?.set({ clientRequestId: rejected });
			}
			const client = clientOf(c);
			if (client) {
				log?.set({ client });
			}
			await next();
			const keyed = Boolean(c.req.header(IDEMPOTENCY_HEADER));
			log?.set({
				...(keyed
					? {
							idempotency: {
								keyed,
								replayed: c.res.headers.has(IDEMPOTENT_REPLAY_HEADER),
							},
						}
					: {}),
				route: loggedRoute(c),
			});
			const rewritten = await withRequestIdInError(c.res, id);
			if (rewritten) {
				c.res = undefined;
				c.res = rewritten;
			}
			c.header(REQUEST_ID_HEADER, id);
		});
		markRequestLogFinished(c.get("log"));
	};
}
