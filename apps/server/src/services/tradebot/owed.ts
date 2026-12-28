// What players still owe: gems or credits from a payment that was taken back
// (a trade Steam reversed, a card payment that was refunded) after they were
// spent. Each debt is a ledger row that changes no balance and says how much;
// a debt staff cleared (./settle-debt.ts), or that returned gems paid
// (./collect-debt.ts), is named by a row of its own.
import { LedgerEntryModel } from "@hype/db";

import type { ClientSession, ObjectId } from "../commerce/types";

export type DebtCurrency = "credits" | "gems";

const DEBT_REASONS = [
	"exchange.bot-reversed-owed",
	"exchange.card-refunded-owed",
];
const SETTLED_REASON = "exchange.owed-settled";
export const DEBT_PAID_REASON = "exchange.owed-paid";

interface OwedRow {
	_id: ObjectId;
	currency: DebtCurrency;
	meta?: {
		debts?: { amount: number; id: string }[];
		entries?: string[];
		owed?: number;
	};
	reason: string;
	refId?: string;
	userId: ObjectId;
}

export interface OpenDebt {
	/** What is left of it. */
	amount: number;
	currency: DebtCurrency;
	/** The ledger row that wrote it down. */
	id: string;
	/** The payment that was taken back. */
	paymentId: string | null;
	userId: string;
}

/** Every debt of these players that is not cleared and not paid. */
export async function openDebts(
	userIds: ObjectId[],
	session?: ClientSession
): Promise<OpenDebt[]> {
	const rows = await LedgerEntryModel.find(
		{
			reason: { $in: [...DEBT_REASONS, SETTLED_REASON, DEBT_PAID_REASON] },
			userId: { $in: userIds },
		},
		{ currency: 1, meta: 1, reason: 1, refId: 1, userId: 1 },
		session ? { session } : {}
	).lean<OwedRow[]>();
	const settled = new Set(
		rows.flatMap((row) =>
			row.reason === SETTLED_REASON ? (row.meta?.entries ?? []) : []
		)
	);
	const paid = new Map<string, number>();
	for (const { amount, id } of rows.flatMap((row) => row.meta?.debts ?? [])) {
		paid.set(id, (paid.get(id) ?? 0) + amount);
	}
	return rows.flatMap((row) => {
		const id = String(row._id);
		// Only a debt says `owed`.
		const amount = (row.meta?.owed ?? 0) - (paid.get(id) ?? 0);
		return amount <= 0 || settled.has(id)
			? []
			: [
					{
						amount,
						currency: row.currency,
						id,
						paymentId: row.refId ?? null,
						userId: String(row.userId),
					},
				];
	});
}

export async function owedBy(
	userIds: ObjectId[],
	session?: ClientSession
): Promise<(userId: string | ObjectId, currency: DebtCurrency) => number> {
	const owed = new Map<string, number>();
	for (const debt of await openDebts(userIds, session)) {
		const key = `${debt.currency}:${debt.userId}`;
		owed.set(key, (owed.get(key) ?? 0) + debt.amount);
	}
	return (userId, currency) => owed.get(`${currency}:${String(userId)}`) ?? 0;
}
