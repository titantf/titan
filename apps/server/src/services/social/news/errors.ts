// Errors of the news fetcher. A failed fetch is not a failed request: the
// test endpoint answers `{ ok: false, code, message }` and the job stores the
// message as the feed's `lastError`. Messages are plain words written here,
// never text from the fetched body (it could carry anything).

import { DomainError } from "@hype/contracts/errors";
import type { FeedTestErrorCode } from "@hype/contracts/news";

export class FeedFetchError extends DomainError {
	declare readonly code: FeedTestErrorCode;
	/** From a 429 or 503 `Retry-After`: the backoff waits at least this long. */
	readonly retryAfterSeconds?: number;
	/** The source's HTTP status, for `HTTP_ERROR` (not this error's own status). */
	readonly sourceStatus?: number;
	constructor(
		code: FeedTestErrorCode,
		message: string,
		opts: {
			cause?: unknown;
			retryAfterSeconds?: number;
			sourceStatus?: number;
		} = {}
	) {
		super(
			422,
			code,
			message,
			undefined,
			opts.cause === undefined ? undefined : { cause: opts.cause }
		);
		this.name = "FeedFetchError";
		if (opts.retryAfterSeconds !== undefined) {
			this.retryAfterSeconds = opts.retryAfterSeconds;
		}
		if (opts.sourceStatus !== undefined) {
			this.sourceStatus = opts.sourceStatus;
		}
	}
}

/** A fetch error that keeps the thrown value it stands for as its cause. */
export function fetchErrorFrom(
	cause: unknown,
	code: FeedTestErrorCode,
	message: string
): FeedFetchError {
	return new FeedFetchError(code, message, { cause });
}

/** Any thrown value as a fetch error with a safe message. */
export function asFetchError(error: unknown): FeedFetchError {
	if (error instanceof FeedFetchError) {
		return error;
	}
	const code = (error as { code?: string } | null)?.code;
	if (code === "ENOTFOUND" || code === "EAI_AGAIN" || code === "ENODATA") {
		return new FeedFetchError("UNREACHABLE", "The host name does not resolve.");
	}
	if (
		code === "ECONNREFUSED" ||
		code === "ECONNRESET" ||
		code === "EHOSTUNREACH"
	) {
		return new FeedFetchError(
			"UNREACHABLE",
			"The source refused the connection."
		);
	}
	if (
		typeof code === "string" &&
		(code.startsWith("ERR_TLS") || code.includes("CERT"))
	) {
		return new FeedFetchError(
			"UNREACHABLE",
			"The source's certificate is not valid."
		);
	}
	if (
		code === "ETIMEDOUT" ||
		(error as Error | null)?.name === "TimeoutError"
	) {
		return new FeedFetchError("TIMEOUT", "The source did not answer in time.");
	}
	return new FeedFetchError("UNREACHABLE", "The source could not be reached.");
}
