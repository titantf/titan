/**
 * The one error shape of the API.
 *
 * Every non-2xx JSON response is `{ error: { code, message, details? } }`.
 * Server code throws a `DomainError` (or a package subclass of it) and the
 * global `onError` in `apps/server/src/lib/http.ts` renders it; route files do
 * not need their own `.onError` / try-catch adapters.
 *
 * This module is dependency-free so service code stays unit-testable without
 * Hono or the database, and so web/native can share the types.
 */

/** HTTP statuses a domain error may carry. */
export type ErrorStatus =
	| 400
	| 401
	| 402
	| 403
	| 404
	| 405
	| 409
	| 410
	| 412
	| 413
	| 415
	| 422
	| 423
	| 425
	| 428
	| 429
	| 500
	| 501
	| 502
	| 503
	| 504;

/**
 * Throw from services or handlers: `throw new DomainError(409, "ALREADY_JOINED", "…")`.
 * `code` is a stable SCREAMING_SNAKE identifier clients can switch on;
 * `message` is human-readable; `details` is optional structured data.
 */
export class DomainError extends Error {
	readonly status: ErrorStatus;
	readonly code: string;
	readonly details?: unknown;
	constructor(
		status: ErrorStatus,
		code: string,
		message?: string,
		details?: unknown,
		options?: { cause?: unknown }
	) {
		super(message ?? code, options);
		this.name = "DomainError";
		this.status = status;
		this.code = code;
		if (details !== undefined) {
			this.details = details;
		}
	}
}

export const isDomainError = (value: unknown): value is DomainError =>
	value instanceof DomainError;

/** `error` member of every error response. */
export interface ApiErrorPayload {
	code: string;
	details?: unknown;
	message: string;
	/**
	 * The request's id (also sent as `X-Request-Id`): quote it in support
	 * tickets so staff can find the server-side event. Set by the API on
	 * every error it renders.
	 */
	requestId?: string;
}

/** Body of every non-2xx JSON response. */
export interface ApiErrorBody {
	error: ApiErrorPayload;
}

/** Build the standard error body. */
export const errorBody = (
	code: string,
	message: string,
	details?: unknown
): ApiErrorBody => ({
	error: details === undefined ? { code, message } : { code, details, message },
});

/** Error codes the platform itself emits (packages add their own). */
export const COMMON_ERROR_CODES = [
	"BAD_REQUEST",
	"VALIDATION_ERROR",
	"UNAUTHORIZED",
	"FORBIDDEN",
	"NOT_FOUND",
	"CONFLICT",
	"CSRF",
	"RATE_LIMITED",
	"PAYLOAD_TOO_LARGE",
	"UNSUPPORTED_MEDIA_TYPE",
	"IDEMPOTENCY_KEY_REQUIRED",
	"IDEMPOTENCY_KEY_INVALID",
	"IDEMPOTENCY_KEY_REUSED",
	"IN_PROGRESS",
	"IDEMPOTENT_REPLAY_UNAVAILABLE",
	"OUTCOME_UNKNOWN",
	"TRANSACTION_CONFLICT",
	"DATABASE_UNAVAILABLE",
	"INSUFFICIENT_FUNDS",
	"INTERNAL_ERROR",
	/** Unparsable JSON request body. */
	"INVALID_JSON",
	/** Malformed or stale pagination cursor. */
	"INVALID_CURSOR",
	/** An in-game (MOTD) scoped session called a route outside its scope. */
	"SCOPE",
	/** A Better Auth error without a more specific code. */
	"AUTH_ERROR",
	/** Game server token suspended (Game API). */
	"SUSPENDED",
	/** Game API over plain HTTP. */
	"HTTPS_REQUIRED",
	/** Game server token lacks the event capability. */
	"FORBIDDEN_CAPABILITY",
	"SEARCH_BUSY",
] as const;
export type CommonErrorCode = (typeof COMMON_ERROR_CODES)[number];
