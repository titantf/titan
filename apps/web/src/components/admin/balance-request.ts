import type { ApiRequestInit } from "@/lib/api-client";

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
