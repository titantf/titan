// Support tickets (legacy support.php, tickets.php, external/accounts ticket(s).php,
// external/admin ticket(s).php, rss_tickets.php).

import { hasRole } from "@hype/auth";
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
import { emailTicketReply } from "../email/triggers";
import { renderTicketMarkdown } from "./content";
import { alertStaff, DISCORD_COLORS } from "./discord";
import { supportConflict, supportForbidden, supportNotFound } from "./errors";
import type { ClientSession, ObjectIdType } from "./mongo";
import { notifyUser } from "./notify";
import {
	loadPeople,
	type PersonSummary,
	personOrUnknown,
	SITE_AUTHOR,
} from "./people";
import { statusLabel } from "./ticket-list";
import {
	supportReplyNotification,
	ticketHref,
	writeTicketReply,
} from "./ticket-replies";

export { statusLabel } from "./ticket-list";
export { ticketHref } from "./ticket-replies";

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

export const adminTicketHref = (n: number) => `/admin/support/tickets/${n}`;

export interface OpenTicketInput {
	actor: Actor;
	category: string;
	message: string;
	ref?: { id: string; type: TicketRefType };
	session?: ClientSession;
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
						category: input.category,
						message: input.message,
						number,
						ref: input.ref,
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
	body: { category: string; subject: string; message: string }
) {
	const ticket = await openTicket({ actor, ...body });
	alertNewTicket(ticket.number, body);
	return { number: ticket.number };
}

function alertNewTicket(
	number: number,
	body: { category: string; subject: string; message: string }
) {
	alertStaff({
		color: DISCORD_COLORS.created,
		description: body.message,
		ticketNumber: number,
		title: `New Ticket #${number}: ${body.category} (${body.subject})`,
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
			html: renderTicketMarkdown(r.message),
			id: String(r._id),
			staff: r.staff,
		})),
		ticket: {
			category: ticket.category,
			createdAt: ticket.createdAt,
			html: renderTicketMarkdown(ticket.message),
			id: String(ticket._id),
			number: ticket.number,
			owner: personOrUnknown(people, ticket.userId),
			ref: ticket.ref?.type
				? { id: ticket.ref.id ?? null, type: ticket.ref.type }
				: null,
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
 * legacy "Post & Close Ticket" button.
 */
export async function replyToTicket(
	number: number,
	actor: Actor,
	message: string,
	opts: { asStaff?: boolean; close?: boolean } = {}
) {
	const asStaff = opts.asStaff === true;
	const result = await withTransaction(async (session) => {
		const ticket = await loadTicketFor(number, actor, asStaff, session);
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
					{
						href: ticketHref(ticket.number),
						message: `Ticket #${ticket.number} has been closed. If your issue has not been resolved, you can reopen it by adding a reply.`,
						ref: ticket.number,
						title: "Ticket Closed",
						type: "support.ticket.closed",
					},
					session
				);
			}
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
				{
					href: ticketHref(ticket.number),
					message: `Ticket #${ticket.number} has been closed. If your issue has not been resolved, you can reopen it by adding a reply.`,
					ref: ticket.number,
					title: "Ticket Closed",
					type: "support.ticket.closed",
				},
				session
			);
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

const XML_ESCAPES: Record<string, string> = {
	"'": "&apos;",
	'"': "&quot;",
	"&": "&amp;",
	"<": "&lt;",
	">": "&gt;",
};
const xml = (s: string) => s.replace(/[&<>"']/g, (c) => XML_ESCAPES[c] ?? c);

/** rss_tickets.php: 10 latest tickets as RSS 2.0 (staff only). */
export async function ticketsRss(siteUrl: string): Promise<string> {
	const docs = await SupportTicketModel.find(
		{},
		{ category: 1, createdAt: 1, message: 1, number: 1, status: 1, subject: 1 }
	)
		.sort({ number: -1 })
		.limit(10)
		.lean();
	const items = docs
		.map((t) => {
			const link = `${siteUrl}${adminTicketHref(t.number)}`;
			return `<item><title>${xml(`${t.subject} (${t.category}) [${statusLabel(t.status)}]`)}</title><link>${xml(link)}</link><guid>${xml(link)}</guid><pubDate>${new Date(t.createdAt).toUTCString()}</pubDate><description>${xml(t.message)}</description></item>`;
		})
		.join("");
	return `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel><title>Support Tickets</title><link>${xml(`${siteUrl}/admin/support/tickets`)}</link><description>Latest support tickets</description>${items}</channel></rss>`;
}

/** Ticket category for ban appeals (support.php "Bans" group). */
export const BAN_APPEAL_CATEGORY = "Appeal a Ban";
/** Lock rows expire on their own (TTL index on `rate_limits.resetAt`). */
const BAN_APPEAL_LOCK_TTL_MS = 60_000;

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
