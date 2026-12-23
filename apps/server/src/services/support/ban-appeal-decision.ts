// A staff vote on a ban appeal answers the appeal ticket itself: the site's
// support sender posts the result and closes the ticket, inside the vote's
// transaction (services/admin/ban-reviews.ts). The player gets the usual
// "Support Reply" notification, and after the commit the required
// appeal-result mail, like any staff close of an appeal.
import { SupportTicketModel, TICKET_STATUS } from "@hype/db";

import { emailTicketReply } from "../email/triggers";
import type { ClientSession, ObjectIdType } from "./mongo";
import { notifyUser } from "./notify";
import { SITE_AUTHOR, SITE_AUTHOR_ID } from "./people";
import { supportReplyNotification, writeTicketReply } from "./ticket-replies";

export interface AppealMail {
	ownerId: ObjectIdType;
	replyId: string;
	subject: string;
	ticketNumber: number;
}

/** Results posted before #1474 went on with the vote count, or root's note. */
const OLD_DECISION_RE =
	/^(Staff reviewed your appeal and (?:kept|lifted) your ban\.) (?:Staff voted|Root decided)[\s\S]*$/;

/**
 * A ticket reply as its owner reads it: the staff vote and a note kept to
 * staff are cut from the results the site posted on ban appeals.
 */
export const replyTextForPlayer = (reply: {
	message: string;
	staff?: boolean | null;
	userId: ObjectIdType | string;
}): string =>
	reply.staff === true && String(reply.userId) === SITE_AUTHOR.id
		? reply.message.replace(OLD_DECISION_RE, "$1")
		: reply.message;

/** Post the decision on appeal ticket `number` and close it. Null when the ticket is gone. */
export async function postAppealDecision(
	number: number,
	message: string,
	session: ClientSession
): Promise<AppealMail | null> {
	const ticket = await SupportTicketModel.findOne({ number })
		.select({ subject: 1, userId: 1 })
		.session(session)
		.lean();
	if (!ticket) {
		return null;
	}
	const reply = await writeTicketReply(
		{
			author: { userId: SITE_AUTHOR_ID },
			message,
			staff: true,
			status: TICKET_STATUS.closed,
			ticketId: ticket._id,
		},
		session
	);
	await notifyUser(ticket.userId, supportReplyNotification(number), session);
	return {
		ownerId: ticket.userId,
		replyId: String(reply._id),
		subject: ticket.subject,
		ticketNumber: number,
	};
}

/** After the commit: the appeal-result mail. */
export function mailAppealDecision(mail: AppealMail): void {
	emailTicketReply({
		appeal: true,
		closed: true,
		ownerId: mail.ownerId,
		replyId: mail.replyId,
		subject: mail.subject,
		ticketNumber: mail.ticketNumber,
	});
}
