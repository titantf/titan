/**
 * Server error helpers. Dependency-free (no env, no database) so services,
 * middleware and tests can import them without booting the app.
 *
 * Every thrown `DomainError` (and therefore `HttpError` and every package
 * error class that extends `DomainError`) is rendered by the global
 * `onError` as `{ error: { code, message, details? } }` with its status.
 */
import type { ErrorStatus } from "@hype/contracts/errors";
import { DomainError } from "@hype/contracts/errors";
import type { ContentfulStatusCode } from "hono/utils/http-status";

export {
	type ApiErrorBody,
	DomainError,
	errorBody,
	isDomainError,
} from "@hype/contracts/errors";

/** Throw anywhere in a handler; rendered as `{ error: { code, message, details? } }`. */
export class HttpError extends DomainError {
	constructor(
		status: ContentfulStatusCode,
		code: string,
		message?: string,
		details?: unknown
	) {
		super(status as ErrorStatus, code, message, details);
		this.name = "HttpError";
	}
}

export const badRequest = (message = "Bad request", details?: unknown) =>
	new HttpError(400, "BAD_REQUEST", message, details);
export const unauthorized = (message = "Sign in required") =>
	new HttpError(401, "UNAUTHORIZED", message);
export const forbidden = (message = "Forbidden") =>
	new HttpError(403, "FORBIDDEN", message);
export const notFound = (message = "Not found") =>
	new HttpError(404, "NOT_FOUND", message);
export const conflict = (message = "Conflict", details?: unknown) =>
	new HttpError(409, "CONFLICT", message, details);
export const tooManyRequests = (message = "Too many requests") =>
	new HttpError(429, "RATE_LIMITED", message);

/** The message of a caught value, for logs (not for clients). */
export const errorMessage = (error: unknown): string =>
	error instanceof Error ? error.message : String(error);
