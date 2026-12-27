import { DomainError } from "@hype/contracts/errors";
import {
	type ShopCurrency,
	shopAmountText,
} from "@hype/contracts/shop-currency";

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
 * Throw 409 PRICE_CHANGED when `price` (credits in cents, or whole gems) is
 * more than the buyer was shown: a deal that ended while the page was open
 * never charges more than the page said. A lower price is simply charged.
 * With a `shownCurrency` (a shop item, #233) another currency is refused at
 * any price, and so are gems without a shown price.
 */
export function assertShownPrice(
	price: number,
	shown?: number,
	currency: ShopCurrency = "credits",
	shownCurrency?: ShopCurrency
): void {
	const seen =
		shownCurrency === undefined ||
		(shownCurrency === currency &&
			(shown !== undefined || currency === "credits"));
	if (seen && (shown === undefined || price <= shown)) {
		return;
	}
	throw new CommerceError(
		409,
		"PRICE_CHANGED",
		`The price changed to ${shopAmountText(currency, price)}. Nothing was charged.`,
		{ details: { currency, price } }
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
