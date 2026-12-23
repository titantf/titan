import { DomainError } from "@hype/contracts/errors";

/**
 * Domain error thrown by commerce services (no HTTP/env dependencies so the
 * services stay unit-testable). The commerce router maps it to the standard
 * `{ error: { code, message, details? } }` body.
 */
export class CommerceError extends DomainError {
	declare readonly status: 400 | 401 | 403 | 404 | 409 | 422 | 429 | 503;
	constructor(
		status: CommerceError["status"],
		code: string,
		message: string,
		options: { cause?: unknown; details?: unknown } = {}
	) {
		super(status, code, message, options.details, { cause: options.cause });
		this.name = "CommerceError";
	}
}

/**
 * Throw 409 PRICE_CHANGED when `price` (credits, cents) is more than the
 * buyer was shown: a deal that ended while the page was open never charges
 * more than the page said. A lower price is simply charged.
 */
export function assertShownPrice(price: number, shown?: number): void {
	if (shown === undefined || price <= shown) {
		return;
	}
	throw new CommerceError(
		409,
		"PRICE_CHANGED",
		`The price changed to $${(price / 100).toFixed(2)}. Nothing was charged.`,
		{ details: { currency: "credits", price } }
	);
}

/** Mongo duplicate-key error (E11000). */
export { isDuplicateKeyError as isDuplicateKey } from "@hype/db/lib/errors";

/** Build a CommerceError that wraps a caught error (keeps it as `cause`). */
export const wrapError = (
	cause: unknown,
	status: CommerceError["status"],
	code: string,
	message: string
): CommerceError => new CommerceError(status, code, message, { cause });
