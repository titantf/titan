// The notices a ticket leaves in its author's bell.
import { mongoose } from "@hype/db";

import { markSeenElsewhere } from "../core/notifications-read";

/** What ./ticket-replies.ts sends: staff answered, staff closed it. */
const TICKET_NOTICES = ["support.ticket.closed", "support.ticket.reply"];

/**
 * The player has the ticket open as it was at `at`: their notices about it up
 * to then are read. A newer answer still counts in the bell.
 */
export const readTicketNotices = (
	userId: string,
	number: number,
	at: Date
): Promise<void> =>
	markSeenElsewhere(new mongoose.Types.ObjectId(userId), {
		createdAt: { $lte: at },
		"payload.ref": number,
		type: { $in: TICKET_NOTICES },
	});
