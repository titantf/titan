// The end of a ban appeal: whoever decides it (a staff vote or root,
// services/admin/ban-reviews.ts; staff lifting the ban, or taking back the
// strike behind it; the appeal's own page, services/admin/ban-appeal-admin.ts),
// or when the ban is over first (services/admin/ban-review-sweep.ts), the site's
// support sender posts the result on the appeal and the status is set, inside
// the decision's transaction. The player gets a notification, and after the
// commit the required appeal-result mail.
import {
	type BanAppealState,
	OPEN_BAN_APPEAL_STATUSES,
} from "@hype/contracts/ban-appeal";
import { BanAppealModel } from "@hype/db";

import { emailTicketReply } from "../email/triggers";
import { notifyAppellant, writeAppealMessage } from "./ban-appeal-store";
import type { ClientSession, ObjectIdType } from "./mongo";
import { SITE_AUTHOR, SITE_AUTHOR_ID } from "./people";

export interface AppealMail {
	ownerId: ObjectIdType;
	replyId: string;
	ticketNumber: number;
}

export type AppealOutcome = Exclude<BanAppealState, "new" | "reviewing">;

export const APPEAL_ACCEPTED_TEXT =
	"Staff reviewed your appeal and lifted your ban.";
/** Accepted, but a ban given while staff voted still keeps the player out. */
export const APPEAL_ACCEPTED_OTHER_BAN_TEXT = `${APPEAL_ACCEPTED_TEXT} You got another ban since, and that one is still active.`;
export const APPEAL_DENIED_TEXT =
	"Staff reviewed your appeal and kept your ban.";
export const APPEAL_STRIKE_TEXT =
	"Staff took back a strike, and that lifted your ban.";
export const APPEAL_ENDED_TEXT =
	"Your ban ended before staff decided on your appeal.";

/** Results posted before #1474 went on with the vote count, or root's note. */
const OLD_DECISION_RE =
	/^(Staff reviewed your appeal and (?:kept|lifted) your ban\.) (?:Staff voted|Root decided)[\s\S]*$/;

/**
 * A message as the player reads it: the staff vote and a note kept to staff
 * are cut from the results the site posted on ban appeals.
 */
export const replyTextForPlayer = (reply: {
	message: string;
	staff?: boolean | null;
	userId: ObjectIdType | string;
}): string =>
	reply.staff === true && String(reply.userId) === SITE_AUTHOR.id
		? reply.message.replace(OLD_DECISION_RE, "$1")
		: reply.message;

export interface AppealEnd {
	/** Staff member who decided it alone; null for a staff vote. */
	byId: ObjectIdType | string | null;
	/** What the player reads. */
	message: string;
	/** Staff's reason, for the console only. */
	note: string | null;
	outcome: AppealOutcome;
}

/**
 * Decide the open appeal `where` finds (by number, or a player's). Null when
 * there is none, or it is decided already.
 */
export async function postAppealDecision(
	where: { number: number } | { userId: ObjectIdType | string },
	end: AppealEnd,
	now: Date,
	session: ClientSession
): Promise<AppealMail | null> {
	const appeal = await BanAppealModel.findOne({
		...where,
		status: { $in: OPEN_BAN_APPEAL_STATUSES },
	})
		.select({ number: 1, userId: 1 })
		.session(session)
		.lean<{ _id: ObjectIdType; number: number; userId: ObjectIdType }>();
	if (!appeal) {
		return null;
	}
	const { id } = await writeAppealMessage(
		{
			appealId: appeal._id,
			author: { userId: SITE_AUTHOR_ID },
			message: end.message,
			set: {
				decidedAt: now,
				decidedById: end.byId,
				decisionNote: end.note,
				status: end.outcome,
			},
			staff: true,
		},
		now,
		session
	);
	await notifyAppellant(appeal, "decided", session);
	return { ownerId: appeal.userId, replyId: id, ticketNumber: appeal.number };
}

/** After the commit: the appeal-result mail. */
export function mailAppealDecision(mail: AppealMail): void {
	emailTicketReply({
		appeal: true,
		closed: true,
		ownerId: mail.ownerId,
		replyId: mail.replyId,
		subject: "Ban appeal",
		ticketNumber: mail.ticketNumber,
	});
}
