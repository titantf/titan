// Notifications of player contracts: the author on approve, reject, takedown,
// review timeout, every paid completion and the final refund; a completer
// whose run a takedown closed. The copy is built by pure functions
// (services/notification-copy.test.ts checks them) and written inside the
// caller's transaction.
import type { mongoose } from "@hype/db";

import { notify } from "../core/notifications";
import { usd } from "./money";

type Id = mongoose.Types.ObjectId | string;
type Session = mongoose.ClientSession;

export type PlayerContractEvent =
	| { kind: "approved" }
	| { kind: "rejected"; reason: string; refundCents: number }
	| { kind: "expired"; refundCents: number }
	| { kind: "takenDown"; reason: string; refundCents: number }
	| { completer: string; cents: number; kind: "completed" }
	| { kind: "settled"; refundCents: number }
	| { kind: "runClosed" };

const TYPES: Record<PlayerContractEvent["kind"], string> = {
	approved: "player_contract.approved",
	completed: "player_contract.completed",
	expired: "player_contract.expired",
	rejected: "player_contract.rejected",
	runClosed: "player_contract.run_closed",
	settled: "player_contract.settled",
	takenDown: "player_contract.taken_down",
};

const SENTENCE_END = /[.!?]$/u;

const sentence = (text: string) => {
	const t = text.trim();
	return SENTENCE_END.test(t) ? t : `${t}.`;
};

/** Title and message of a player contract notification. */
export function playerContractCopy(
	name: string,
	event: PlayerContractEvent
): { message: string; title: string } {
	const job = `"${name}"`;
	switch (event.kind) {
		case "approved":
			return {
				message: `Your job ${job} is live on the Player Jobs board.`,
				title: "Job approved",
			};
		case "rejected":
			return {
				message: `Your job ${job} was not approved: ${sentence(event.reason)} You got ${usd(event.refundCents)} back, the listing fee included.`,
				title: "Job not approved",
			};
		case "expired":
			return {
				message: `Your job ${job} was not reviewed within 72 hours, so it was withdrawn. You got ${usd(event.refundCents)} back, the listing fee included.`,
				title: "Job withdrawn",
			};
		case "takenDown":
			return {
				message: `Staff took down your job ${job}: ${sentence(event.reason)} The unpaid ${usd(event.refundCents)} went back to you. The listing fee is kept.`,
				title: "Job taken down",
			};
		case "completed":
			return {
				message: `${event.completer} completed your job ${job} and was paid ${usd(event.cents)} from its escrow.`,
				title: "Job completed",
			};
		case "settled":
			return {
				message:
					event.refundCents > 0
						? `Your job ${job} has ended. The unpaid ${usd(event.refundCents)} went back to you.`
						: `Your job ${job} has ended. Every slot was paid out.`,
				title: "Job ended",
			};
		default:
			return {
				message: `The job ${job} was taken down, so your run was closed without a fee.`,
				title: "Job closed",
			};
	}
}

/** Notify `recipientId` about the player contract `pc`. */
export async function notifyPlayerContract(
	recipientId: Id,
	pc: { _id: Id; name: string },
	event: PlayerContractEvent,
	session: Session
): Promise<void> {
	await notify(
		{
			category: "system",
			href: `/workshop/contracts/${String(pc._id)}`,
			...playerContractCopy(pc.name, event),
			payload: { playerContractId: String(pc._id) },
			recipientId,
			type: TYPES[event.kind],
		},
		session
	);
}
