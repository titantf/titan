// A player's own ban appeal on the ban page (#1474): the one ticket a banned
// account may read and answer. Always the caller's latest "Appeal a Ban"
// ticket, looked up by their account and never by a number they send, so no
// other ticket opens here. The routes are in routes/core/ban-appeal.ts.
import type {
	BanAppealMessage,
	BanAppealThread,
} from "@hype/contracts/ban-appeal";
import { SupportTicketModel, TICKET_STATUS } from "@hype/db";

import { supportNotFound } from "./errors";
import type { ObjectIdType } from "./mongo";
import {
	type Actor,
	BAN_APPEAL_CATEGORY,
	getTicketThread,
	replyToTicket,
	statusLabel,
} from "./tickets";

export interface BanAppealStatus {
	number: number;
	status: number;
	statusLabel: string;
}

/** The player's latest ban appeal (open or not), for the /banned page. */
export async function latestBanAppeal(
	userId: string | ObjectIdType
): Promise<BanAppealStatus | null> {
	const t = await SupportTicketModel.findOne({
		category: BAN_APPEAL_CATEGORY,
		userId,
	})
		.sort({ _id: -1 })
		.select({ number: 1, status: 1 })
		.lean();
	return t
		? { number: t.number, status: t.status, statusLabel: statusLabel(t.status) }
		: null;
}

/** The latest appeal as a conversation: only the fields the player may see. */
export async function banAppealThread(
	actor: Actor,
	{ banned }: { banned: boolean }
): Promise<BanAppealThread | null> {
	const latest = await latestBanAppeal(actor.userId);
	if (!latest) {
		return null;
	}
	const { replies, ticket } = await getTicketThread(latest.number, actor);
	const appeal: BanAppealMessage = {
		author: ticket.owner.name,
		createdAt: ticket.createdAt.toISOString(),
		html: ticket.html,
		id: ticket.id,
		staff: false,
	};
	return {
		canReply: banned && ticket.status !== TICKET_STATUS.closed,
		createdAt: appeal.createdAt,
		messages: [
			appeal,
			...replies.map((r) => ({
				author: r.author.name,
				createdAt: r.createdAt.toISOString(),
				html: r.html,
				id: r.id,
				staff: r.staff === true,
			})),
		],
		number: ticket.number,
		status: ticket.status,
		statusLabel: ticket.statusLabel,
	};
}

/**
 * Answer the latest appeal while it is open. `number` is the appeal the player
 * was looking at: any other ticket, their own ones included, is not found.
 */
export async function replyToBanAppeal(
	actor: Actor,
	number: number,
	message: string
) {
	const latest = await latestBanAppeal(actor.userId);
	if (latest?.number !== number) {
		throw supportNotFound("This appeal does not exist.");
	}
	return await replyToTicket(number, actor, message, { appeal: true });
}
