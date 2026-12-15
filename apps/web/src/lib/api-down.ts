/**
 * "API down" detection: the web is up but cannot reach the API (no
 * connection, a DNS failure, a timeout or abort, or a 502/503/504 that is not
 * the API's own JSON). Pages then show the API-down screen (copy in
 * lib/api-down-copy.ts) with no ref, instead of "Something went wrong".
 *
 * One detector, {@link isApiUnreachable}, pure and client-safe, shared by:
 *   - the server fetch helper (lib/api.ts), through {@link asApiDown}, which
 *     throws {@link ApiUnavailableError}; its fixed `digest` survives Next's
 *     production error masking, so a boundary can tell it from a real bug;
 *   - the proxy's watch (lib/health.ts `checkApiReady`, lib/api-watch.ts);
 *   - every error boundary (site, admin, global).
 * Real errors of other kinds (an API 500, a bug) stay real errors.
 */
import { ApiError } from "@hype/contracts/http-client";

/** `digest` of every API-down error (Next passes a preset digest to the client). */
export const API_DOWN_DIGEST = "TITAN_API_DOWN";
/** `error.code` of the proxy's 503 for `/api/*` while the API is down. */
export const API_DOWN_CODE = "API_UNAVAILABLE";

/** Body of the proxy's 503 for `/api/*` while the API is down. */
export const API_DOWN_API_BODY = {
	error: {
		code: API_DOWN_CODE,
		message: "titan.tf is updating. Please try again soon.",
	},
};

/** Statuses a gateway (Cloudflare, Caddy, Next's rewrite) answers for a down origin. */
const GATEWAY_STATUSES = new Set([502, 503, 504, 520, 521, 522, 523, 524]);
/**
 * Next's `/api` rewrite answers a plain-text 500 when it cannot reach the
 * API; the API's own 500s are JSON with a real code (INTERNAL_ERROR...), so
 * only the bare `HTTP_500` counts.
 */
const REWRITE_DOWN_STATUS = 500;
/** Codes that mean "the API is not serving", whoever answered. */
const DOWN_CODES = new Set([API_DOWN_CODE, "MAINTENANCE"]);

/**
 * A response error that means the API is down: a gateway status (or the
 * rewrite's plain 500) whose body was not the API's JSON (`HTTP_<status>`),
 * or a down code. The API's own
 * 503s (BOT_API_DISABLED, OUTCOME_UNKNOWN, TRANSACTION_CONFLICT...) are
 * answers of a running API, not an outage.
 */
export function isGatewayFailure(status: number, code: string): boolean {
	if (DOWN_CODES.has(code)) {
		return true;
	}
	return (
		(GATEWAY_STATUSES.has(status) || status === REWRITE_DOWN_STATUS) &&
		code === `HTTP_${status}`
	);
}

/** Error codes of a connection that never got an answer (Node, undici, Bun). */
const NETWORK_CODES = new Set([
	"EAI_AGAIN",
	"ECONNREFUSED",
	"ECONNRESET",
	"EHOSTUNREACH",
	"ENETUNREACH",
	"ENOTFOUND",
	"EPIPE",
	"ETIMEDOUT",
	"UND_ERR_CONNECT_TIMEOUT",
	"UND_ERR_HEADERS_TIMEOUT",
	"UND_ERR_SOCKET",
	"UND_ERR_CLOSED",
	"ConnectionRefused",
	"ConnectionClosed",
	"FailedToOpenSocket",
]);
/** A fetch that ran out of time or was aborted (AbortSignal.timeout, a client timeout). */
const TIMEOUT_NAMES = new Set([
	"TimeoutError",
	"RequestTimeoutError",
	"AbortError",
]);
/** Node and Bun, Chrome, Firefox, Safari. */
const FETCH_FAILED =
	/^fetch failed$|^Unable to connect|^Failed to fetch$|^NetworkError when attempting to fetch resource|^Load failed$/i;

const codeOf = (value: unknown): string | undefined => {
	const code = (value as { code?: unknown } | null)?.code;
	return typeof code === "string" ? code : undefined;
};

const nameOf = (value: unknown): string | undefined => {
	const name = (value as { name?: unknown } | null)?.name;
	return typeof name === "string" ? name : undefined;
};

/**
 * Name of the network failure (`EAI_AGAIN`, `TimeoutError`, `AbortError`...)
 * or null when `error` is not one. DOMExceptions count (a timeout signal's
 * reason is one, and not an Error subclass in every runtime).
 */
export function networkFailure(error: unknown): string | null {
	if (!(error instanceof Error || error instanceof DOMException)) {
		return null;
	}
	const name = nameOf(error);
	if (name && TIMEOUT_NAMES.has(name)) {
		return name;
	}
	const { cause } = error as { cause?: unknown };
	const code = codeOf(error) ?? codeOf(cause);
	if (code && NETWORK_CODES.has(code)) {
		return code;
	}
	const causeName = nameOf(cause);
	if (causeName && TIMEOUT_NAMES.has(causeName)) {
		return causeName;
	}
	if (name === "TypeError" && FETCH_FAILED.test(error.message)) {
		return code ?? "fetch failed";
	}
	return null;
}

/**
 * Thrown by the server fetch helper when the API cannot be reached or a
 * gateway answers for it. An ApiError (503 `API_UNAVAILABLE`, or the
 * gateway's status) so callers that branch on ApiError keep working; its
 * fixed `digest` reaches the client boundary in production.
 */
export class ApiUnavailableError extends ApiError {
	readonly digest = API_DOWN_DIGEST;
	constructor(
		reason: string,
		{
			cause,
			path,
			requestId,
			status = 503,
		}: {
			cause?: unknown;
			path?: string;
			requestId?: string;
			status?: number;
		} = {}
	) {
		super(
			status,
			API_DOWN_CODE,
			`API unavailable${path ? ` for ${path}` : ""} (${reason})`,
			undefined,
			requestId
		);
		this.name = "ApiUnavailableError";
		if (cause !== undefined) {
			this.cause = cause;
		}
	}
}

/**
 * Why `error` means the API cannot be reached (`EAI_AGAIN`, `502 HTTP_502`,
 * `digest`...), or null when it is a real error of another kind.
 */
export function unreachableReason(error: unknown): string | null {
	if (!error || typeof error !== "object") {
		return null;
	}
	if ((error as { digest?: unknown }).digest === API_DOWN_DIGEST) {
		return API_DOWN_DIGEST;
	}
	if (error instanceof ApiError) {
		return isGatewayFailure(error.status, error.code)
			? `${error.status} ${error.code}`
			: null;
	}
	return networkFailure(error);
}

/**
 * The one "API unreachable" test: the server's digest, an
 * ApiUnavailableError, a gateway answer ({@link isGatewayFailure}), or a
 * network failure / timeout / abort ({@link networkFailure}).
 */
export const isApiUnreachable = (error: unknown): boolean =>
	unreachableReason(error) !== null;

/** The error boundaries' name for {@link isApiUnreachable}. */
export const isApiDownError = isApiUnreachable;

/** `error` as an ApiUnavailableError when it means the API is down, else unchanged. */
export function asApiDown(error: unknown, path?: string): unknown {
	if (error instanceof ApiUnavailableError) {
		return error;
	}
	const reason = unreachableReason(error);
	if (!reason) {
		return error;
	}
	return new ApiUnavailableError(reason, {
		cause: error,
		path,
		...(error instanceof ApiError
			? { requestId: error.requestId, status: error.status }
			: {}),
	});
}
