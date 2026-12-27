// The words of taking a contract off the board: the button, the sign-in link
// for visitors and what the confirm says before anything happens.
import type { EntryFee } from "@hype/contracts/contract-entry-fee";
import {
	CONTRACT_GRACE_SECONDS,
	formatSpan,
} from "@hype/contracts/contract-time";
import {
	formatCredits,
	formatCreditsFull,
	formatNumberFull,
} from "@/lib/format";
import type { HubContract } from "./types";

const NOUN: Partial<Record<HubContract["kind"], string>> = {
	class: "class contract",
	job: "contract",
	side: "side contract",
};

/** Market, side and class contracts are taken from the board (campaigns start on their own). */
export const takesFromBoard = (c: HubContract): boolean =>
	NOUN[c.kind] !== undefined;

/** The exact price, never shortened: "$12,500.00 credits", "50 gems". */
export const entryFeeText = ({ amount, currency }: EntryFee): string =>
	currency === "credits"
		? formatCreditsFull(amount, { unit: true })
		: `${formatNumberFull(amount)} ${amount === 1 ? "gem" : "gems"}`;

/** The entry fee on a card or row (#214), or null: it costs nothing to take. */
export function entryFeeLine(c: HubContract): string | null {
	if (!c.entryFee) {
		return null;
	}
	const waiting = c.status === "offered" || c.status === "locked";
	return `${waiting ? "Entry fee" : "Entry fee paid"}: ${entryFeeText(c.entryFee)}`;
}

/**
 * One press takes it, without the confirm (#2030): no entry fee, no late fee
 * and free to drop, so there is nothing to agree to. A side contract counts
 * toward the day's number even when it is dropped, so that one still asks.
 */
export const takenAtOnce = (c: HubContract): boolean =>
	c.kind !== "side" && !c.entryFee && !c.dropFees && c.lateFeeCents <= 0;

export interface TakeWords {
	button: string;
	/** The confirm's own button: it names the entry fee, if there is one. */
	confirm: string;
	description: string;
	signIn: string;
	title: string;
}

export function takeWords(c: HubContract): TakeWords {
	const noun = NOUN[c.kind] ?? "contract";
	const limit =
		c.timeLimitSeconds === null
			? null
			: `The time limit of ${formatSpan(c.timeLimitSeconds * 1000)} starts now.`;
	const price = c.entryFee ? entryFeeText(c.entryFee) : null;
	const freeDrop = price
		? "Dropping it costs nothing more."
		: "Dropping it is free.";
	let fees: string;
	if (c.kind === "side") {
		fees = `${freeDrop} It counts toward today's side contracts even if you drop it.`;
	} else if (c.lateFeeCents > 0) {
		const drop = c.dropFees
			? `Dropping it costs ${formatCredits(c.dropFees.startCents, { unit: true })} at the start, less as the timer runs down, and ${formatCredits(c.dropFees.overdueCents, { unit: true })} once the time is up.`
			: "Dropping it costs credits, less as the timer runs down.";
		fees = `${drop} If it is still not finished ${formatSpan(CONTRACT_GRACE_SECONDS * 1000)} after the time limit, it ends and a late fee of ${formatCredits(c.lateFeeCents, { unit: true })} is charged.`;
	} else {
		fees = freeDrop;
	}
	return {
		button: `Take ${noun}`,
		confirm: price ? `Pay ${price} and take it` : `Take ${noun}`,
		description: [
			price
				? `The entry fee of ${price} is taken now. You do not get it back if you drop the contract.`
				: null,
			limit,
			c.lateUnpaid
				? "Finish it in time: a Workshop contract finished late pays nothing."
				: null,
			"Its tasks count while you play on a Titan server. It takes one of your contract places until it is done.",
			fees,
		]
			.filter(Boolean)
			.join(" "),
		signIn: `Sign in to take this ${noun}`,
		title: `Take ${c.name}?`,
	};
}
