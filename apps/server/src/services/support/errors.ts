import { DomainError } from "@hype/contracts/errors";

/**
 * Error thrown by support services. Routes convert it to the foundation
 * `HttpError` (see routes/support.ts `onError`), so services stay importable
 * from tests without the server env.
 */
export class SupportError extends DomainError {
	declare readonly status: 400 | 401 | 403 | 404 | 409 | 429;
	constructor(
		status: 400 | 401 | 403 | 404 | 409 | 429,
		code: string,
		message?: string
	) {
		super(status, code, message);
		this.name = "SupportError";
	}
}

export const supportNotFound = (what = "Not found") =>
	new SupportError(404, "NOT_FOUND", what);
export const supportForbidden = (message = "Forbidden") =>
	new SupportError(403, "FORBIDDEN", message);
export const supportConflict = (code: string, message: string) =>
	new SupportError(409, code, message);
