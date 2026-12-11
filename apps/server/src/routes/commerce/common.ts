// Shared bits of the commerce routers.
import { IDEMPOTENCY_HEADER } from "@hype/contracts/idempotency";
import type { Context } from "hono";
import type { AppEnv } from "../../lib/http";
import { HttpError, rateLimit } from "../../lib/http";

/** Spend actions (purchases, exchange orders, checkouts): 30 / minute. */
export const purchaseLimit = rateLimit({
	key: "commerce.purchase",
	max: 30,
	windowMs: 60_000,
});

/**
 * The request's Idempotency-Key, used as the purchase/order request id (the
 * unique (userId, requestId) indexes stay as a second guard behind
 * `idempotent()`). Only call on routes that use `idempotent()`, which has
 * already rejected a missing or malformed key.
 */
export function requestKey(c: Context<AppEnv>): string {
	const key = c.req.header(IDEMPOTENCY_HEADER);
	if (!key) {
		throw new HttpError(
			400,
			"IDEMPOTENCY_KEY_REQUIRED",
			`This action needs an ${IDEMPOTENCY_HEADER} header`
		);
	}
	return key;
}
