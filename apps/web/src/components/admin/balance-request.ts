import { newIdempotencyKey } from "@hype/contracts/idempotency";
import { ApiError, type ApiRequestInit, errorMessage } from "@/lib/api-client";

/**
 * A fresh key for one opened balance form. The server only accepts a real
 * UUID (dashes included), so never hand-roll it (#1060).
 */
export const newBalanceKey = (): string => newIdempotencyKey();

/** Another change went out with this form's key before: this one was refused. */
export const isOtherChange = (error: unknown): boolean =>
	error instanceof ApiError && error.code === "IDEMPOTENCY_KEY_REUSED";

/**
 * Why the change was not saved. After a lost answer staff may correct the
 * form and send it again: the server refuses that, since the first change may
 * be saved. They must look before they send the second one.
 */
export const balanceErrorText = (error: unknown): string =>
	isOtherChange(error)
		? "Nothing sent yet. The change you sent before may be saved already: check the balance, then press the button again to send this one."
		: errorMessage(error);

export interface BalanceAdjustment {
	amount: number;
	currency: string;
	note: string;
}

/**
 * `api.post` arguments for one balance adjustment attempt. The form's key is
 * the `Idempotency-Key` header (the server's ledger reference), so a retry of
 * the same attempt (double click, 503 OUTCOME_UNKNOWN, lost response) replays
 * instead of applying twice. Never sent in the body: the schema strips it.
 */
export function balanceRequest(
	userId: string,
	body: BalanceAdjustment,
	key: string
): [string, BalanceAdjustment, ApiRequestInit] {
	return [`/api/admin/users/${userId}/balance`, body, { idempotencyKey: key }];
}
