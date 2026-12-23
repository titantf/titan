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

interface Refund {
	refundCents: number;
	/** Held reward items that went back too. */
	refundItems?: number;
}

export type PlayerContractEvent =
	| { kind: "approved" }
	| ({ kind: "rejected"; reason: string } & Refund)
	| ({ kind: "expired" } & Refund)
	| ({ kind: "takenDown"; reason: string } & Refund)
	| {
			completer: string;
			cents: number;
			/** Labels of the reward items ("2 x Name Tag"). */
			items?: readonly string[];
			kind: "completed";
	  }
	| ({ kind: "settled" } & Refund)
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

const SENTENCE_END = /[.!?]$/;

const sentence = (text: string) => {
	const t = text.trim();
	return SENTENCE_END.test(t) ? t : `${t}.`;
};

const listed = (parts: readonly string[]) =>
	parts.length > 1
		? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`
		: (parts[0] ?? "");

/** "$20.00", "6 items" or "$20.00 and 6 items". */
export function givenText(cents: number, items = 0): string {
	const counted = `${items} item${items === 1 ? "" : "s"}`;
	return listed([
		...(cents > 0 || items === 0 ? [usd(cents)] : []),
		...(items > 0 ? [counted] : []),
	]);
}

const refundText = (event: Refund) =>
	givenText(event.refundCents, event.refundItems);

/** Title and message of a player contract notification. */
export function playerContractCopy(
	name: string,
	event: PlayerContractEvent
): { message: string; title: string } {
	const job = `"${name}"`;
	switch (event.kind) {
		case "approved":
			return {
				message: `Your contract ${job} is live on the Workshop contracts board.`,
				title: "Contract approved",
			};
		case "rejected":
			return {
				message: `Your contract ${job} was not approved: ${sentence(event.reason)} You got ${refundText(event)} back, the listing fee included.`,
				title: "Contract not approved",
			};
		case "expired":
			return {
				message: `Your contract ${job} was not reviewed within 72 hours, so it was withdrawn. You got ${refundText(event)} back, the listing fee included.`,
				title: "Contract withdrawn",
			};
		case "takenDown":
			return {
				message: `Staff took down your contract ${job}: ${sentence(event.reason)} The unpaid ${refundText(event)} went back to you. The listing fee is kept.`,
				title: "Contract taken down",
			};
		case "completed": {
			const items = event.items ?? [];
			const paid = listed([
				...(event.cents > 0 || items.length === 0 ? [usd(event.cents)] : []),
				...items,
			]);
			return {
				message: `${event.completer} completed your contract ${job} and was paid ${paid} from its escrow.`,
				title: "Contract completed",
			};
		}
		case "settled":
			return {
				message:
					event.refundCents > 0 || (event.refundItems ?? 0) > 0
						? `Your contract ${job} has ended. The unpaid ${refundText(event)} went back to you.`
						: `Your contract ${job} has ended. Every slot was paid out.`,
				title: "Contract ended",
			};
		default:
			return {
				message: `The contract ${job} was taken down, so your run was closed without a fee.`,
				title: "Contract closed",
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
