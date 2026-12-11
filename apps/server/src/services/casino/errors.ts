import { DomainError } from "@hype/contracts/errors";

/**
 * Domain error thrown by casino services. Kept free of the HTTP layer so the
 * services can be unit-tested without booting the server; routes/casino.ts
 * maps it to the standard `{ error: { code, message } }` response.
 */
export class CasinoError extends DomainError {
	declare readonly status: 400 | 403 | 404 | 409;
	constructor(
		status: CasinoError["status"],
		code: string,
		message: string,
		options: { cause?: unknown; details?: unknown } = {}
	) {
		super(
			status,
			code,
			message,
			options.details,
			options.cause === undefined ? undefined : { cause: options.cause }
		);
		this.name = "CasinoError";
	}

	/** Translate a lower-level error into a CasinoError, keeping it as `cause`. */
	static wrap(
		cause: unknown,
		status: CasinoError["status"],
		code: string,
		message: string,
		details?: unknown
	): CasinoError {
		return new CasinoError(status, code, message, { cause, details });
	}
}

/** MongoDB duplicate key error (E11000). */
export { isDuplicateKeyError as isDuplicateKey } from "@hype/db/lib/errors";
