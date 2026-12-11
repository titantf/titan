// Admin balance adjustments (legacy edit.php "Add Gems" / "Add Credits", now
// any currency, credit or debit). Every change goes through the wallet
// (LedgerEntry reason "admin"), is idempotent per request key, notifies the
// player and is written to the staff audit log.
import { MAX_BALANCE_ADJUSTMENT } from "@hype/contracts/admin";
import type { mongoose } from "@hype/db";
import { LedgerEntryModel, NotificationModel, ProfileModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import type { Balances, Currency } from "@hype/db/lib/wallet";
import { applyDeltas, formatCredits, getBalances } from "@hype/db/lib/wallet";
import { SUPPORT_SENDER } from "../../lib/site";
import { AdminError } from "./errors";
import type { StaffActor } from "./logs";
import { logStaffAction } from "./logs";

type Id = string | mongoose.Types.ObjectId;

export const ADMIN_LEDGER_REASON = "admin";
export const ADMIN_LEDGER_REF = "AdminAdjustment";

/** Upper bound per single adjustment (sanity guard against typos). */
export const MAX_ADJUSTMENT = MAX_BALANCE_ADJUSTMENT;

export interface AdjustBalanceInput {
	/** Positive = credit, negative = debit (credits are in cents). */
	amount: number;
	currency: Currency;
	/**
	 * The request's `Idempotency-Key` (ledger ref id). A repeated key applies
	 * nothing and returns the current balances.
	 */
	idempotencyKey: string;
	note?: string;
	targetUserId: Id;
}

const CURRENCY_LABEL: Record<Currency, string> = {
	credits: "credits",
	gems: "gems",
	luckycoins: "lucky coins",
	tokens: "tokens",
};

const formatAmount = (currency: Currency, amount: number) =>
	currency === "credits"
		? `$${formatCredits(amount)}`
		: amount.toLocaleString("en-US");

export async function adjustBalance(
	actor: StaffActor,
	input: AdjustBalanceInput
): Promise<Balances> {
	const { amount, currency, idempotencyKey, targetUserId } = input;
	if (
		!Number.isSafeInteger(amount) ||
		amount === 0 ||
		Math.abs(amount) > MAX_ADJUSTMENT
	) {
		throw new AdminError(400, "INVALID_AMOUNT", "Invalid amount");
	}
	if (!idempotencyKey) {
		throw new AdminError(
			400,
			"IDEMPOTENCY_KEY_REQUIRED",
			"An idempotency key is required"
		);
	}
	return await withTransaction(async (session) => {
		// Second guard behind the idempotency middleware: a key that already
		// produced a ledger entry is a replay — return the balances, apply nothing.
		const duplicate = await LedgerEntryModel.exists({
			refId: idempotencyKey,
			refType: ADMIN_LEDGER_REF,
		}).session(session);
		const current = duplicate ? await getBalances(targetUserId, session) : null;
		if (current) {
			return current;
		}
		const profile = await ProfileModel.findOne(
			{ userId: targetUserId },
			{ name: 1, steamId: 1 }
		)
			.session(session)
			.lean();
		if (!profile) {
			throw new AdminError(404, "NOT_FOUND", "Player not found");
		}
		const balances = await applyDeltas(
			targetUserId,
			{ [currency]: amount },
			{
				meta: { by: String(actor.id), note: input.note ?? "" },
				reason: ADMIN_LEDGER_REASON,
				ref: { id: idempotencyKey, type: ADMIN_LEDGER_REF },
				session,
			}
		);
		const abs = formatAmount(currency, Math.abs(amount));
		const label = CURRENCY_LABEL[currency];
		await NotificationModel.create(
			[
				{
					category: "support",
					message:
						amount > 0
							? `${SUPPORT_SENDER} has credited ${abs} ${label} to your account.`
							: `${SUPPORT_SENDER} has removed ${abs} ${label} from your account.`,
					payload: { amount, currency },
					recipientId: targetUserId,
					title: amount > 0 ? "Order Delivered" : "Balance Adjusted",
					type: "admin.balance",
				},
			],
			{ session }
		);
		await logStaffAction(
			actor,
			`${amount > 0 ? "added" : "removed"} ${abs} ${label} ${amount > 0 ? "to" : "from"} "${profile.steamId}"${input.note ? ` (${input.note})` : ""}`,
			{ session }
		);
		return balances;
	});
}
