// Support tickets (legacy support.php, tickets.php, external/accounts ticket(s).php,
// external/admin ticket(s).php, rss_tickets.php).

import { hasRole } from "@hype/auth";
import {
	TICKET_SOURCE_LABELS,
	type TicketSource,
} from "@hype/contracts/support";
import {
	nextSupportNumber,
	RateLimitModel,
	SupportReplyModel,
	SupportTicketModel,
	TICKET_STATUS,
	type TicketRefType,
	type TicketStatus,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { appealUnderReview, reviewAppeal } from "../admin/ban-review-cases";
import { adminXpForReport } from "../admin-xp/hooks-site";
import { emailTicketReply } from "../email/triggers";
import { replyTextForPlayer } from "./ban-appeal-decision";
import { ticketSectionHref } from "./categories";
import { renderTicketMarkdown } from "./content";
import { alertStaff, DISCORD_COLORS } from "./discord";
import { supportConflict, supportForbidden, supportNotFound } from "./errors";
import { queueTicketIssue, ticketIssueView } from "./github-issues";
import type { ClientSession, ObjectIdType } from "./mongo";
import { notifyUser } from "./notify";
import {
	loadPeople,
	type PersonSummary,
	personOrUnknown,
	SITE_AUTHOR,
} from "./people";
import { queueTicketRelay } from "./relays";
import {
	type StoredAttachment,
	ticketAttachmentView,
} from "./ticket-attachments";
import { statusLabel } from "./ticket-list";
import {
	supportReplyNotification,
	ticketClosedNotification,
	writeTicketReply,
} from "./ticket-replies";

export { statusLabel } from "./ticket-list";
export { adminTicketHref, ticketHref } from "./ticket-replies";
export { ticketsRss } from "./ticket-rss";

/** Who is acting (resolved by the route from the session). */
export interface Actor {
	name: string;
	/** Better Auth role; staff = mod+. */
	role: string;
	steamId?: string | null;
	userId: string;
}

export const isStaffRole = (role: string | null | undefined): boolean =>
	hasRole(role, "mod");

export interface OpenTicketInput {
	actor: Actor;
	/** Files already in upload storage (./ticket-attachments.ts). */
	attachments?: StoredAttachment[];
	category: string;
	message: string;
	ref?: { id: string; type: TicketRefType };
	session?: ClientSession;
	/** Where it was opened; left out for the website. */
	source?: Exclude<TicketSource, "site">;
	subject: string;
}

/**
 * Insert a ticket (status 1 Open) with the next ticket number. A ban appeal
 * from a banned player also goes to a staff vote, in the same transaction
 * (services/admin/ban-reviews.ts).
 */
export async function openTicket(input: OpenTicketInput) {
	return await withTransaction(
		async (session) => {
			const number = await nextSupportNumber("ticket", SupportTicketModel);
			const [ticket] = await SupportTicketModel.create(
				[
					{
						attachments: input.attachments?.length
							? input.attachments
							: undefined,
						category: input.category,
						message: input.message,
						number,
						ref: input.ref,
						source: input.source,
						status: TICKET_STATUS.open,
						steamId: input.actor.steamId ?? undefined,
						subject: input.subject,
						userId: input.actor.userId,
					},
				],
				{ session }
			);
			if (!ticket) {
				throw new Error("ticket insert failed");
			}
			if (input.category === BAN_APPEAL_CATEGORY) {
				await reviewAppeal(
					{
						message: input.message,
						target: {
							id: input.actor.userId,
							label: input.actor.name,
							steamId: input.actor.steamId ?? null,
						},
						ticketNumber: number,
					},
					new Date(),
					session
				);
			}
			return ticket;
		},
		{ session: input.session }
	);
}

/** support.php "New Ticket" (+ Discord "New Ticket #n"). */
export async function createUserTicket(
	actor: Actor,
	body: { category: string; subject: string; message: string },
	from: Pick<OpenTicketInput, "attachments" | "source"> = {}
) {
	const ticket = await openTicket({ actor, ...body, ...from });
	alertNewTicket(ticket.number, body, from.source);
	queueTicketIssue(ticket.number, body.category);
	return { number: ticket.number };
}

/** " (from Discord)" in a staff alert; nothing for the website. */
export const viaSource = (source?: TicketSource): string =>
	source ? ` (from ${TICKET_SOURCE_LABELS[source]})` : "";

function alertNewTicket(
	number: number,
	body: { category: string; subject: string; message: string },
	source?: TicketSource
) {
	alertStaff({
		color: DISCORD_COLORS.created,
		description: body.message,
		ticketNumber: number,
		title: `New Ticket #${number}: ${body.category} (${body.subject})${viaSource(source)}`,
	});
}

export { escapeRegex } from "@hype/db/lib/text";

/** Load a ticket by number and enforce owner-or-staff access (legacy IDOR fixed). */
async function loadTicketFor(
	number: number,
	actor: Actor,
	asStaff: boolean,
	session?: ClientSession
) {
	const ticket = await SupportTicketModel.findOne({ number }).session(
		session ?? null
	);
	if (!ticket) {
		throw supportNotFound("This ticket does not exist.");
	}
	const isOwner = String(ticket.userId) === actor.userId;
	if (asStaff ? !isStaffRole(actor.role) : !isOwner) {
		// Do not reveal existence to non-owners.
		throw asStaff
			? supportForbidden()
			: supportNotFound("This ticket does not exist.");
	}
	return ticket;
}

/**
 * Who a reply shows as. The site's support sender only for a reply the site
 * posted itself: a staff reply (`staff` true) under the site author id. With
 * one of the two alone (a player's reply under that id, a staff reply under
 * any other id) the author is looked up like anyone else.
 */
const replyAuthor = (
	people: Map<string, PersonSummary>,
	reply: { staff?: boolean | null; userId: ObjectIdType | string }
): PersonSummary =>
	reply.staff === true && String(reply.userId) === SITE_AUTHOR.id
		? SITE_AUTHOR
		: personOrUnknown(people, reply.userId);

/** Ticket + replies (date ASC), markdown rendered server-side & sanitized. */
export async function getTicketThread(
	number: number,
	actor: Actor,
	asStaff = false
) {
	const ticket = await loadTicketFor(number, actor, asStaff);
	const replies = await SupportReplyModel.find({ ticketId: ticket._id })
		.sort({ createdAt: 1, _id: 1 })
		.lean();
	const people = await loadPeople([
		ticket.userId,
		...replies.map((r) => r.userId),
	]);
	return {
		replies: replies.map((r) => ({
			author: replyAuthor(people, r),
			createdAt: r.createdAt,
			html: renderTicketMarkdown(asStaff ? r.message : replyTextForPlayer(r)),
			id: String(r._id),
			staff: r.staff,
		})),
		ticket: {
			attachments: (ticket.attachments ?? []).map((a) =>
				ticketAttachmentView(ticket.number, a)
			),
			category: ticket.category,
			createdAt: ticket.createdAt,
			...(asStaff ? { github: ticketIssueView(ticket) } : {}),
			html: renderTicketMarkdown(ticket.message),
			id: String(ticket._id),
			number: ticket.number,
			owner: personOrUnknown(people, ticket.userId),
			ref: ticket.ref?.type
				? { id: ticket.ref.id ?? null, type: ticket.ref.type }
				: null,
			...(asStaff ? { section: ticketSectionHref(ticket) } : {}),
			source: ticket.source ?? "site",
			status: ticket.status,
			statusLabel: statusLabel(ticket.status),
			subject: ticket.subject,
		},
	};
}

/**
 * Post a reply. Owner reply → status 1 (Open; reopens a closed ticket, legacy).
 * Staff reply → status 2 (Support Reply) + "Support Reply" notification; with
 * `close` the ticket is then closed (+ "Ticket Closed" notification), like the
 * legacy "Post & Close Ticket" button. `appeal` (the ban page) only answers a
 * ban appeal that is still open and never reopens a decided one.
 */
export async function replyToTicket(
	number: number,
	actor: Actor,
	message: string,
	opts: { appeal?: boolean; asStaff?: boolean; close?: boolean } = {}
) {
	const asStaff = opts.asStaff === true;
	const result = await withTransaction(async (session) => {
		const ticket = await loadTicketFor(number, actor, asStaff, session);
		if (opts.appeal) {
			assertOpenAppeal(ticket);
		}
		if (asStaff && opts.close) {
			await assertNotUnderReview(ticket, session);
		}
		let status: TicketStatus = TICKET_STATUS.open;
		if (asStaff) {
			status = opts.close ? TICKET_STATUS.closed : TICKET_STATUS.supportReply;
		}
		const reply = await writeTicketReply(
			{ author: actor, message, staff: asStaff, status, ticketId: ticket._id },
			session
		);
		if (asStaff) {
			await notifyUser(
				ticket.userId,
				supportReplyNotification(ticket.number),
				session
			);
			if (opts.close) {
				await notifyUser(
					ticket.userId,
					ticketClosedNotification(ticket.number),
					session
				);
			}
			await queueTicketRelay(
				ticket,
				{ close: opts.close === true, kind: "reply", message },
				session
			);
		}
		return {
			category: ticket.category,
			message: ticket.message,
			number: ticket.number,
			ownerId: ticket.userId,
			replyId: String(reply._id),
			status,
			subject: ticket.subject,
		};
	});
	alertStaff({
		color: DISCORD_COLORS.reply,
		description: `${actor.name} replied: ${message}`,
		ticketNumber: result.number,
		title: `Ticket #${result.number} Reply: ${result.subject} (${result.category})`,
	});
	if (result.status === TICKET_STATUS.closed) {
		alertStaff({
			color: DISCORD_COLORS.closed,
			description: result.message,
			ticketNumber: result.number,
			title: `Ticket #${result.number} Closed: ${result.subject} (${result.category})`,
		});
		// Only staff close with a reply: an answered ticket pays (#1164).
		await adminXpForReport(result.number, actor.userId, { answered: true });
	}
	if (asStaff) {
		emailTicketReply({
			appeal: result.category === BAN_APPEAL_CATEGORY,
			closed: result.status === TICKET_STATUS.closed,
			message,
			ownerId: result.ownerId,
			replyId: result.replyId,
			staffName: actor.name,
			subject: result.subject,
			ticketNumber: result.number,
		});
	}
	return {
		number: result.number,
		replyId: result.replyId,
		status: result.status,
		statusLabel: statusLabel(result.status),
	};
}

/** The ban page answers an open ban appeal, no other ticket and no decided one. */
function assertOpenAppeal(ticket: { category: string; status: number }): void {
	if (ticket.category !== BAN_APPEAL_CATEGORY) {
		throw supportNotFound("This appeal does not exist.");
	}
	if (ticket.status === TICKET_STATUS.closed) {
		throw supportConflict(
			"APPEAL_CLOSED",
			"This appeal is closed and takes no more replies."
		);
	}
}

/** Staff can not close an appeal while the staff vote on it runs: the vote closes it. */
async function assertNotUnderReview(
	ticket: { category: string; number: number },
	session: ClientSession
): Promise<void> {
	if (
		ticket.category === BAN_APPEAL_CATEGORY &&
		(await appealUnderReview(ticket.number, session))
	) {
		throw supportConflict(
			"BAN_REVIEW_OPEN",
			"A staff vote decides this appeal and closes it. Vote on it under Ban reviews."
		);
	}
}

/** Close (status 0). Idempotent: closing a closed ticket is a no-op (no duplicate notification). */
export async function closeTicket(
	number: number,
	actor: Actor,
	opts: { asStaff?: boolean } = {}
) {
	const asStaff = opts.asStaff === true;
	const changed = await withTransaction(async (session) => {
		const ticket = await loadTicketFor(number, actor, asStaff, session);
		if (asStaff) {
			await assertNotUnderReview(ticket, session);
		}
		const res = await SupportTicketModel.updateOne(
			{ _id: ticket._id, status: { $ne: TICKET_STATUS.closed } },
			{ $set: { status: TICKET_STATUS.closed } },
			{ session }
		);
		if (res.modifiedCount === 0) {
			return null;
		}
		if (asStaff) {
			await notifyUser(
				ticket.userId,
				ticketClosedNotification(ticket.number),
				session
			);
			await queueTicketRelay(ticket, { kind: "closed" }, session);
		}
		return ticket;
	});
	if (changed) {
		alertStaff({
			color: DISCORD_COLORS.closed,
			description: changed.message,
			ticketNumber: changed.number,
			title: `Ticket #${changed.number} Closed: ${changed.subject} (${changed.category})`,
		});
		await adminXpForReport(changed.number, asStaff ? actor.userId : null, {
			answered: changed.status === TICKET_STATUS.supportReply,
		});
		// A ban appeal closed by staff is a decision: required mail.
		if (asStaff && changed.category === BAN_APPEAL_CATEGORY) {
			emailTicketReply({
				appeal: true,
				closed: true,
				ownerId: changed.userId,
				replyId: `close-${Date.now()}`,
				subject: changed.subject,
				ticketNumber: changed.number,
			});
		}
	}
	return {
		number,
		status: TICKET_STATUS.closed,
		statusLabel: statusLabel(TICKET_STATUS.closed),
	};
}

/** Ticket status by id for the reports / applications / sponsorships tables. */
export async function ticketStatusMap(ids: ObjectIdType[]) {
	const docs = await SupportTicketModel.find(
		{ _id: { $in: ids } },
		{ number: 1, status: 1 }
	).lean();
	return new Map(
		docs.map((d) => [String(d._id), { number: d.number, status: d.status }])
	);
}

/** Ticket category for ban appeals (support.php "Bans" group). */
export const BAN_APPEAL_CATEGORY = "Appeal a Ban";
/** Lock rows expire on their own (TTL index on `rate_limits.resetAt`). */
const BAN_APPEAL_LOCK_TTL_MS = 60_000;

/**
 * Sign-in-free ban appeal (the banned player can not hold a session; the
 * caller proved the SteamID with a ban token). One open appeal at a time: a
 * second submission while one is open returns that appeal instead.
 *
 * Atomic: the check and the insert run in one transaction that also writes a
 * per-user lock row, so concurrent submissions conflict on that row and the
 * retried ones see the appeal the first one committed (one ticket, one staff
 * alert). Not a unique index: players may also file an "Appeal a Ban" ticket
 * from the normal support form.
 */
export async function createBanAppeal(
	actor: Actor,
	message: string
): Promise<{ created: boolean; number: number }> {
	const body = {
		category: BAN_APPEAL_CATEGORY,
		message,
		subject: "Ban appeal",
	};
	const result = await withTransaction(async (session) => {
		await RateLimitModel.updateOne(
			{ key: `lock:support.ban-appeal:${actor.userId}` },
			{
				$inc: { count: 1 },
				$set: { resetAt: new Date(Date.now() + BAN_APPEAL_LOCK_TTL_MS) },
			},
			{ session, upsert: true }
		);
		const open = await SupportTicketModel.findOne({
			category: BAN_APPEAL_CATEGORY,
			status: { $ne: TICKET_STATUS.closed },
			userId: actor.userId,
		})
			.select({ number: 1 })
			.session(session)
			.lean();
		if (open) {
			return { created: false, number: open.number };
		}
		const ticket = await openTicket({ actor, ...body, session });
		return { created: true, number: ticket.number };
	});
	if (result.created) {
		alertNewTicket(result.number, body);
	}
	return result;
}
