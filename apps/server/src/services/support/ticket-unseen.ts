// What staff have not seen stays in the queue: a bulk action on the ticket list
// that puts tickets away (close, delete, "waiting on player") leaves out the
// ones with words of the player that came after the list was loaded.
import type { TicketBulkInput } from "@hype/contracts/support-bulk";
import { SupportReplyModel } from "@hype/db";

import type { ClientSession, ObjectIdType } from "./mongo";

const putsAway = (input: TicketBulkInput): boolean =>
	input.action === "close" ||
	input.action === "delete" ||
	(input.action === "status" && input.status === "waiting");

/**
 * Why this ticket is left alone, or null. Picked tickets say when each last
 * changed on the list (`shown`), "select all matching" when the list was
 * loaded (`listedAt`). An answer that is stored at this very moment writes the
 * same ticket, so one of the two transactions runs again and sees the other.
 */
export async function unseenReason(
	input: TicketBulkInput,
	t: { _id: ObjectIdType; createdAt?: Date | null; number: number },
	session: ClientSession
): Promise<string | null> {
	const shown = input.shown?.[t.number] ?? input.listedAt;
	if (!(shown && putsAway(input))) {
		return null;
	}
	const since = new Date(shown);
	if (input.listedAt && t.createdAt && t.createdAt > since) {
		return "opened after this list was loaded, read it first";
	}
	const answer = await SupportReplyModel.exists({
		createdAt: { $gt: since },
		staff: { $ne: true },
		ticketId: t._id,
	}).session(session);
	return answer ? "has a new answer from the player, read it first" : null;
}
