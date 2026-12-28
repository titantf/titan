import { DomainError } from "@hype/contracts/errors";

/**
 * Errors thrown by admin services. Kept free of server imports (env, auth) so
 * services stay testable with `bun test`; the admin router maps them to the
 * standard `{ error: { code, message, details? } }` shape.
 */
export class AdminError extends DomainError {
	declare readonly status: 400 | 403 | 404 | 409 | 502 | 503;
	constructor(
		status: AdminError["status"],
		code: string,
		message?: string,
		options: { cause?: unknown; details?: unknown } = {}
	) {
		super(status, code, message, options.details, { cause: options.cause });
		this.name = "AdminError";
	}
}
