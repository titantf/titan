// The API's error rendering (app.onError and app.notFound): every DomainError
// as { error: { code, message, details? } }, the retryable 503s for database
// blips and transaction conflicts, wallet and zod errors, and internals hidden
// in production. Re-exported by lib/http.ts.
import { READ_TIMEOUT_CODE } from "@hype/contracts/read-limits";
import { TWO_STEP_REFUSALS } from "@hype/contracts/two-step";
import { isCommitOutcomeUnknown } from "@hype/db/lib/tx";
import { InsufficientFunds, WalletError } from "@hype/db/lib/wallet";
import { isAPIError } from "better-auth/api";
import type { Context, ErrorHandler, NotFoundHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";
import { ENV } from "../env.server";
import { DomainError, errorBody } from "./errors";
import type { AppEnv } from "./http";
import { staffRefusal } from "./staff-gate";

const MALFORMED_JSON_RE = /^Malformed JSON/;

const isProd = ENV.NODE_ENV === "production";

/** Hono's own exceptions: body limit, malformed JSON, everything else `HTTP_<status>`. */
function httpExceptionResponse(c: Context<AppEnv>, err: HTTPException) {
	const status = err.status as ContentfulStatusCode;
	if (status === 413) {
		return c.json(
			errorBody("PAYLOAD_TOO_LARGE", "Request body too large"),
			413
		);
	}
	// Hono's validator rejects an unparsable JSON body with a bare 400.
	if (status === 400 && MALFORMED_JSON_RE.test(err.message)) {
		return c.json(
			errorBody("INVALID_JSON", "Malformed JSON in request body"),
			400
		);
	}
	return c.json(errorBody(`HTTP_${status}`, err.message || "Error"), status);
}

/**
 * `app.onError(onError)` — renders every `DomainError` (HttpError and the
 * package error classes) as `{ error: { code, message, details? } }`, maps
 * wallet/zod errors, hides internals of unexpected errors in production.
 * Route files should not need their own `.onError` adapters.
 */
export const onError: ErrorHandler<AppEnv> = (thrown, c) => {
	const err = staffRefusal(thrown, c);
	if (err instanceof DomainError && TWO_STEP_REFUSALS.includes(err.code)) {
		c.set("twoStepRefused", true);
	}
	const transient = renderTransient(err, c);
	if (transient) {
		logExpectedError(err, c, transient.status);
		return transient;
	}
	const res = renderError(err, c);
	if (res.status < 500) {
		logExpectedError(err, c, res.status);
	}
	return res;
};

/**
 * Infrastructure blips are retryable 503s with Retry-After, logged at
 * `warn` (no stack): a commit whose outcome is unknown (OUTCOME_UNKNOWN —
 * the idempotency record is kept, so the same-key retry cannot act twice),
 * a transaction that kept losing write conflicts (TRANSACTION_CONFLICT —
 * nothing committed), an unreachable / failing-over database
 * (DATABASE_UNAVAILABLE) and a read that took too long (READ_TIMEOUT).
 */
function renderTransient(err: Error, c: Context<AppEnv>): Response | null {
	if (isCommitOutcomeUnknown(err)) {
		c.header("Retry-After", String(OUTCOME_UNKNOWN_RETRY_AFTER_SECONDS));
		return c.json(
			errorBody(
				"OUTCOME_UNKNOWN",
				"We could not confirm whether this action went through. Retry it (the same request is never applied twice) or reload to check."
			),
			503
		);
	}
	if (isTransactionConflict(err)) {
		return renderConflict(c);
	}
	if (isDatabaseUnavailable(err)) {
		c.header("Retry-After", String(DATABASE_RETRY_AFTER_SECONDS));
		return c.json(
			errorBody(
				"DATABASE_UNAVAILABLE",
				"The service is briefly unavailable. Please try again."
			),
			503
		);
	}
	if (isReadTimeout(err)) {
		c.header("Retry-After", String(READ_TIMEOUT_RETRY_AFTER_SECONDS));
		return c.json(
			errorBody(READ_TIMEOUT_CODE, "This took too long. Please try again."),
			503
		);
	}
	return null;
}

/** Seconds before retrying a request whose commit outcome was unknown. */
export const OUTCOME_UNKNOWN_RETRY_AFTER_SECONDS = 2;
/** Seconds before retrying after DATABASE_UNAVAILABLE. */
export const DATABASE_RETRY_AFTER_SECONDS = 1;
/**
 * Seconds before retrying after a RATE_LIMITED that does not know its wait
 * (too many open streams, one message too many). What the website waits too
 * (packages/site/src/lib/query-policy.ts).
 */
export const RATE_LIMITED_RETRY_AFTER_SECONDS = 10;
/** Seconds before retrying after READ_TIMEOUT. */
export const READ_TIMEOUT_RETRY_AFTER_SECONDS = 5;

const UNAVAILABLE_ERROR_NAMES = new Set([
	/** Ours: lib/read-deadline.ts. */
	"DatabaseDownError",
	"MongoNetworkError",
	"MongoNetworkTimeoutError",
	"MongoPoolClearedError",
	"MongoServerSelectionError",
	"MongooseServerSelectionError",
	"MongoNotConnectedError",
	"MongoTopologyClosedError",
]);
/**
 * HostUnreachable, HostNotFound, NetworkTimeout, ShutdownInProgress,
 * PrimarySteppedDown, SocketException, NotWritablePrimary,
 * InterruptedAtShutdown, InterruptedDueToReplStateChange,
 * NotPrimaryNoSecondaryOk, NotPrimaryOrSecondary.
 */
const UNAVAILABLE_CODES = new Set([
	6, 7, 89, 91, 189, 9001, 10_107, 11_600, 11_602, 13_435, 13_436,
]);
const UNAVAILABLE_LABELS = ["RetryableWriteError", "ResetPool"];
/**
 * Mongoose keeps a call while no server is there and gives up after 10 s with
 * a plain MongooseError: the call was never sent.
 */
const NEVER_SENT = /buffering timed out after \d+ms$/;

/** A MongoDB error that means "the database is briefly unreachable". */
export function isDatabaseUnavailable(err: unknown, depth = 0): boolean {
	if (typeof err !== "object" || err === null || depth > 2) {
		return false;
	}
	const e = err as {
		cause?: unknown;
		code?: unknown;
		message?: unknown;
		name?: unknown;
	};
	if (typeof e.name === "string" && UNAVAILABLE_ERROR_NAMES.has(e.name)) {
		return true;
	}
	if (e.name === "MongooseError" && NEVER_SENT.test(String(e.message))) {
		return true;
	}
	if (typeof e.code === "number" && UNAVAILABLE_CODES.has(e.code)) {
		return true;
	}
	if (UNAVAILABLE_LABELS.some((label) => hasLabel(err, label))) {
		return true;
	}
	return isDatabaseUnavailable(e.cause, depth + 1);
}

/** MongoDB stopped the operation at its `maxTimeMS` (MaxTimeMSExpired). */
const MAX_TIME_EXPIRED = 50;

/** The answer or one of its queries went past its time (lib/read-deadline.ts). */
export function isReadTimeout(err: unknown, depth = 0): boolean {
	if (typeof err !== "object" || err === null || depth > 2) {
		return false;
	}
	const e = err as { cause?: unknown; code?: unknown; name?: unknown };
	return (
		e.name === "ReadTimeoutError" ||
		e.code === MAX_TIME_EXPIRED ||
		isReadTimeout(e.cause, depth + 1)
	);
}

function hasLabel(err: object, label: string): boolean {
	const e = err as {
		errorLabels?: unknown;
		errorLabelSet?: unknown;
		hasErrorLabel?: unknown;
	};
	if (typeof e.hasErrorLabel === "function") {
		return (e.hasErrorLabel as (l: string) => boolean).call(err, label);
	}
	return (
		(Array.isArray(e.errorLabels) && e.errorLabels.includes(label)) ||
		(e.errorLabelSet instanceof Set && e.errorLabelSet.has(label))
	);
}

/**
 * Expected client errors (401/403/404/409/429…) are part of normal traffic:
 * record them on the request's wide event at `warn`, without a stack. evlog's
 * Hono middleware logs `c.error` at `error` level, so it is cleared here.
 */
function logExpectedError(err: Error, c: Context<AppEnv>, status: number) {
	c.error = undefined;
	const code =
		err instanceof DomainError || err instanceof InsufficientFunds
			? err.code
			: (err as { code?: unknown }).code;
	c.get("log")?.warn(err.message, {
		error: { code, message: err.message, name: err.name, status },
	});
}

/**
 * A transaction that kept losing write conflicts after `withTransaction`'s
 * retries (WriteConflict / `TransientTransactionError`). Nothing was
 * committed, so the request can simply be repeated.
 */
export function isTransactionConflict(err: unknown): boolean {
	if (typeof err !== "object" || err === null) {
		return false;
	}
	const e = err as {
		code?: unknown;
		codeName?: unknown;
		errorLabels?: unknown;
		errorLabelSet?: unknown;
		hasErrorLabel?: unknown;
	};
	if (e.code === 112 || e.codeName === "WriteConflict") {
		return true;
	}
	if (typeof e.hasErrorLabel === "function") {
		return (e.hasErrorLabel as (l: string) => boolean).call(
			err,
			"TransientTransactionError"
		);
	}
	return (
		(Array.isArray(e.errorLabels) &&
			e.errorLabels.includes("TransientTransactionError")) ||
		(e.errorLabelSet instanceof Set &&
			e.errorLabelSet.has("TransientTransactionError"))
	);
}

/** Seconds a client waits before repeating a request that hit TRANSACTION_CONFLICT. */
export const CONFLICT_RETRY_AFTER_SECONDS = 1;

/** Retryable, never a generic 500 (the idempotency key is released for 5xx). */
const renderConflict = (c: Context<AppEnv>): Response => {
	c.header("Retry-After", String(CONFLICT_RETRY_AFTER_SECONDS));
	return c.json(
		errorBody(
			"TRANSACTION_CONFLICT",
			"Too many concurrent updates; nothing was changed. Please try again."
		),
		503
	);
};

const renderError = (err: Error, c: Context<AppEnv>): Response => {
	if (err instanceof DomainError) {
		// A domain error may say when to retry (e.g. the game batch's 429).
		const retryAfter = (err as { retryAfterSeconds?: unknown })
			.retryAfterSeconds;
		if (typeof retryAfter === "number" && retryAfter > 0) {
			c.header("Retry-After", String(Math.ceil(retryAfter)));
		} else if (
			err.status === 429 &&
			err.code === "RATE_LIMITED" &&
			!c.res.headers.has("Retry-After")
		) {
			c.header("Retry-After", String(RATE_LIMITED_RETRY_AFTER_SECONDS));
		}
		return c.json(
			errorBody(err.code, err.message, err.details),
			err.status as ContentfulStatusCode
		);
	}
	if (isAPIError(err)) {
		// Better Auth errors from server-side `auth.api.*` calls.
		const status = (err.statusCode || 400) as ContentfulStatusCode;
		const code =
			{ 401: "UNAUTHORIZED", 403: "FORBIDDEN", 404: "NOT_FOUND" }[
				status as 401 | 403 | 404
			] ?? "AUTH_ERROR";
		return c.json(errorBody(code, err.message || "Request failed"), status);
	}
	if (err instanceof InsufficientFunds) {
		return c.json(
			errorBody(err.code, err.message, {
				currency: err.currency,
				required: err.required,
			}),
			400
		);
	}
	if (err instanceof WalletError) {
		return c.json(errorBody(err.code, err.message), 400);
	}
	if (err instanceof z.ZodError) {
		return c.json(
			errorBody("VALIDATION_ERROR", "Invalid input", z.flattenError(err)),
			400
		);
	}
	if (err instanceof HTTPException) {
		return httpExceptionResponse(c, err);
	}
	c.get("log").error(err instanceof Error ? err : new Error(String(err)));
	if (!isProd) {
		console.error(err);
	}
	return c.json(
		errorBody(
			"INTERNAL_ERROR",
			isProd
				? "Internal Server Error"
				: String(err instanceof Error ? err.message : err)
		),
		500
	);
};

export const onNotFound: NotFoundHandler<AppEnv> = (c) =>
	c.json(
		errorBody("NOT_FOUND", `No route for ${c.req.method} ${c.req.path}`),
		404
	);
