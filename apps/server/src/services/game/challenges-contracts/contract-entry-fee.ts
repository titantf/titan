// The entry fee of a contract (#214), in credits or gems. It is taken when the
// player takes the contract, in the same transaction, and kept on the run
// (`ContractRun.entryFee`), so a later change of the price touches nobody who
// already paid. When it comes back:
// - staff switched the contract off and its open run is purged;
// - the time ran out and nothing of it was ever counted.
// It never comes back when the player drops the contract.
import type { EntryFee } from "@hype/contracts/contract-entry-fee";
import { EntryFeeSchema } from "@hype/contracts/contract-entry-fee";
import { ContractRunModel, type mongoose, NotificationModel } from "@hype/db";
import { credit, debit, formatCredits } from "@hype/db/lib/wallet";

import { collectDebt, debtPaidText } from "../../tradebot/collect-debt";
import type { EventCtx } from "../core/registry";

type Id = mongoose.Types.ObjectId;

/** The fee stored on a contract or a run; undefined when there is none. */
export function entryFeeOf(stored: unknown): EntryFee | undefined {
	const fee = EntryFeeSchema.safeParse(stored);
	return fee.success ? fee.data : undefined;
}

/** "$5.00 credits", "25 gems". */
export const entryFeeText = ({ amount, currency }: EntryFee): string =>
	currency === "credits"
		? `$${formatCredits(amount)} credits`
		: `${amount.toLocaleString("en-US")} ${amount === 1 ? "gem" : "gems"}`;

/**
 * Refuses the accept unless `seen`, the price the player confirmed, is the
 * price now. An older plugin sends none, so it cannot take a contract with a
 * fee. A server that may not move money cannot charge one.
 */
export function checkEntryFee(
	ctx: EventCtx,
	fee: EntryFee | undefined,
	seen: EntryFee | undefined
): void {
	if (
		fee &&
		ctx.origin !== "site" &&
		!ctx.server.capabilities.includes("value")
	) {
		ctx.reject(
			"FEE_NOT_HERE",
			"This contract has an entry fee. Take it on titan.tf or on an official Titan server."
		);
	}
	if (fee && !seen) {
		ctx.reject(
			"FEE_UNCONFIRMED",
			`This contract has an entry fee of ${entryFeeText(fee)}.`
		);
	}
	if (fee?.amount !== seen?.amount || fee?.currency !== seen?.currency) {
		ctx.reject(
			"FEE_CHANGED",
			fee
				? `The entry fee of this contract is ${entryFeeText(fee)} now.`
				: "This contract has no entry fee any more."
		);
	}
}

/** The run is the reference of the charge and of its return: gems go back to the part that paid. */
const refOf = (runId: Id) => ({ id: runId, type: "ContractRun" });

/** Takes the fee of a new run. Too low a balance throws, and undoes the accept. */
export async function chargeEntryFee(
	ctx: EventCtx,
	runId: Id,
	{ amount, currency }: EntryFee
): Promise<void> {
	if (currency === "credits") {
		ctx.budget("creditsSpentCents", amount);
	}
	const balance = await debit(ctx.userId as Id, currency, amount, {
		meta: { eventId: ctx.eventId, runId: String(runId) },
		reason: `${ctx.origin === "site" ? "site" : "game"}:contracts.entryFee`,
		ref: refOf(runId),
		session: ctx.session,
	});
	ctx.hot(
		ctx.steamId as string,
		currency === "credits" ? "wallet.credits" : "wallet.gems",
		balance
	);
}

export interface PaidRun {
	_id: Id;
	/** As stored: `amount`, `currency` and, once returned, `refundedAt`. */
	entryFee?: unknown;
	userId?: Id | null;
}

/** Whether nothing the player did ever counted for this run. */
export const isUntouched = (run: {
	lastProgressAt?: Date | null;
	score?: number | null;
}): boolean => !(run.lastProgressAt || (run.score ?? 0) > 0);

/**
 * Give the entry fee of a run back and tell the player why. The run is marked
 * in the same write that checks it, so a second call returns nothing.
 */
export async function returnEntryFee(
	run: PaidRun,
	why: string,
	now: Date,
	session: mongoose.ClientSession
): Promise<boolean> {
	const fee = entryFeeOf(run.entryFee);
	if (!(fee && run.userId)) {
		return false;
	}
	const marked = await ContractRunModel.updateOne(
		{
			_id: run._id,
			"entryFee.amount": { $gt: 0 },
			"entryFee.refundedAt": null,
		},
		{ $set: { "entryFee.refundedAt": now } },
		{ session }
	);
	if (marked.modifiedCount !== 1) {
		return false;
	}
	const runId = String(run._id);
	await credit(run.userId, fee.currency, fee.amount, {
		meta: { runId },
		reason: "game:contracts.entryFeeReturn",
		ref: refOf(run._id),
		session,
	});
	const debtPaid =
		fee.currency === "gems"
			? await collectDebt(run.userId, fee.amount, session)
			: 0;
	await NotificationModel.create(
		[
			{
				category: "system",
				createdAt: now,
				message: `You got ${entryFeeText(fee)} back.${debtPaidText(debtPaid)} ${why}`,
				payload: { href: "/contracts", runId },
				recipientId: run.userId,
				title: "Contract entry fee returned",
				type: "contracts.feeReturned",
			},
		],
		{ session }
	);
	return true;
}
