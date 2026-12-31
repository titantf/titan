// Support tickets (legacy support.php, tickets.php, external/accounts ticket(s).php,
// external/admin ticket(s).php, rss_tickets.php). Bug reports, player reports and
// the conversations of applications and sponsorship requests are opened, answered
// and closed by the same functions, in their own collections (./cases.ts, #1629).

import { hasRole } from "@hype/auth";
import {
	TICKET_SOURCE_LABELS,
	type TicketSource,
} from "@hype/contracts/support";
import {
	nextSupportNumber,
	SupportTicketModel,
	TICKET_STATUS,
	type TicketRefType,
	type TicketStatus,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { adminXpForReport } from "../admin-xp/hooks-site";
import { emailTicketReply } from "../email/triggers";
import { type CaseStore, storeOf, storeOfNumber } from "./cases";
import { BAN_APPEAL_CATEGORY, bugAreaOf } from "./categories";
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
	tellsAuthor,
	ticketClosedNotification,
	writeTicketReply,
} from "./ticket-replies";
import { ticketSectionHref } from "./ticket-section";
import {
	assertCanOpenPublic,
	createTopicWithTicket,
	ticketTopic,
} from "./topics";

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
	/** What it is about; `steamId`: the reported player of a player report. */
	ref?: { id: string; steamId?: string; type: TicketRefType };
	session?: ClientSession;
	/** Where it was opened; left out for the website. */
	source?: Exclude<TicketSource, "site">;
	subject: string;
}

/** Insert a record of the kind its category names (status 1 Open), next ticket number. */
export async function openTicket(input: OpenTicketInput) {
	const { records } = storeOf(input.category);
	const area = bugAreaOf(input.category);
	return await withTransaction(
		async (session) => {
			const number = await nextSupportNumber("ticket", SupportTicketModel);
			const [ticket] = await records.create(
				[
					{
						attachments: input.attachments?.length
							? input.attachments
							: undefined,
						bug: area ? { area } : undefined,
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
			return ticket;
		},
		{ session: input.session }
	);
}

/**
 * support.php "New Ticket" (+ Discord "New Ticket #n"). Private, unless the
 * player said `public`: then it is a public topic from its first moment (#166),
 * both or neither.
 */
export async function createUserTicket(
	actor: Actor,
	input: {
		category: string;
		message: string;
		public?: boolean | undefined;
		subject: string;
	},
	from: Pick<OpenTicketInput, "attachments" | "source"> = {}
) {
	const { public: isPublic, ...body } = input;
	if (isPublic) {
		await assertCanOpenPublic(actor, body);
	}
	const ticket = await withTransaction(async (session) => {
		const opened = await openTicket({ actor, ...body, ...from, session });
		if (isPublic) {
			await createTopicWithTicket(opened, session);
		}
		return opened;
	});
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
		title: `New ${storeOf(body.category).name} #${number}: ${body.category} (${body.subject})${viaSource(source)}`,
	});
}

/** Load a record by number, with its store, and enforce owner-or-staff access (legacy IDOR fixed). */
async function loadTicketFor(
	number: number,
	actor: Actor,
	asStaff: boolean,
	session?: ClientSession
) {
	const store = await storeOfNumber(number, session);
	const ticket = await store.records
		.findOne({ number })
		.session(session ?? null);
	// The tickets ban appeals were until they got their own records (#1629).
	if (!ticket || ticket.category === BAN_APPEAL_CATEGORY) {
		throw supportNotFound("This ticket does not exist.");
	}
	const isOwner = String(ticket.userId) === actor.userId;
	if (asStaff ? !isStaffRole(actor.role) : !isOwner) {
		// Do not reveal existence to non-owners.
		throw asStaff
			? supportForbidden()
			: supportNotFound("This ticket does not exist.");
	}
	return { store, ticket };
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
	const { store, ticket } = await loadTicketFor(number, actor, asStaff);
	const replies = await store.messages
		.find({ ticketId: ticket._id })
		.sort({ createdAt: 1, _id: 1 })
		.lean();
	const [people, section, topic] = await Promise.all([
		loadPeople([ticket.userId, ...replies.map((r) => r.userId)]),
		asStaff ? ticketSectionHref(ticket) : null,
		ticketTopic(ticket),
	]);
	return {
		replies: replies.map((r) => ({
			author: replyAuthor(people, r),
			createdAt: r.createdAt,
			html: renderTicketMarkdown(r.message, r.createdAt),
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
			html: renderTicketMarkdown(ticket.message, ticket.createdAt),
			id: String(ticket._id),
			number: ticket.number,
			owner: personOrUnknown(people, ticket.userId),
			ref: ticket.ref?.type
				? { id: ticket.ref.id ?? null, type: ticket.ref.type }
				: null,
			...(asStaff ? { section } : {}),
			source: ticket.source ?? "site",
			status: ticket.status,
			statusLabel: statusLabel(ticket.status),
			subject: ticket.subject,
		},
		topic,
	};
}

/**
 * Staff close what they read: with an answer of the player that their page did
 * not show yet, the record stays open. `seen` is how many of the player's
 * answers it showed; left out, nothing is checked. An answer that is stored at
 * this very moment writes the same record, so one of the two transactions runs
 * again and sees the other.
 */
async function assertAllRead(
	store: CaseStore,
	ticketId: ObjectIdType,
	seen: number | undefined,
	session: ClientSession
): Promise<void> {
	if (seen === undefined) {
		return;
	}
	const answers = await store.messages
		.countDocuments({ staff: { $ne: true }, ticketId })
		.session(session);
	if (answers > seen) {
		throw supportConflict(
			"NEW_ANSWER",
			"The player has answered in the meantime, so this is still open. Read the new answer first."
		);
	}
}

/** What is left once a reply or a close is stored: alerts, email, staff XP. */
export type AfterCommit = () => Promise<void>;

interface ReplyOptions {
	asStaff?: boolean;
	close?: boolean;
	/** With `close`: the player's answers on the page (`assertAllRead`). */
	seen?: number | undefined;
}

/**
 * The stored part of `replyToTicket`, in the transaction of the caller, who
 * runs `after` once it is committed.
 */
export async function storeTicketReply(
	number: number,
	actor: Actor,
	message: string,
	{ session, ...opts }: ReplyOptions & { session: ClientSession }
) {
	const asStaff = opts.asStaff === true;
	const { store, ticket } = await loadTicketFor(
		number,
		actor,
		asStaff,
		session
	);
	if (asStaff && opts.close) {
		await assertAllRead(store, ticket._id, opts.seen, session);
	}
	// Staff may answer their own ticket: they know what they wrote.
	const tellOwner = asStaff && tellsAuthor(ticket, actor.userId);
	let status: TicketStatus = TICKET_STATUS.open;
	if (asStaff) {
		status = opts.close ? TICKET_STATUS.closed : TICKET_STATUS.supportReply;
	}
	const reply = await writeTicketReply(
		{
			author: actor,
			message,
			staff: asStaff,
			status,
			store,
			ticketId: ticket._id,
		},
		session
	);
	if (tellOwner) {
		await notifyUser(
			ticket.userId,
			supportReplyNotification(ticket.number, store.name),
			session
		);
		if (opts.close) {
			await notifyUser(
				ticket.userId,
				ticketClosedNotification(ticket.number, store.name),
				session
			);
		}
		await queueTicketRelay(
			ticket,
			{ close: opts.close === true, kind: "reply", message },
			session,
			store.name
		);
	}
	const result = {
		category: ticket.category,
		message: ticket.message,
		name: store.name,
		number: ticket.number,
		ownerId: ticket.userId,
		replyId: String(reply._id),
		status,
		subject: ticket.subject,
	};
	const after: AfterCommit = async () => {
		alertStaff({
			color: DISCORD_COLORS.reply,
			description: `${actor.name} replied: ${message}`,
			ticketNumber: result.number,
			title: `${result.name} #${result.number} Reply: ${result.subject} (${result.category})`,
		});
		if (status === TICKET_STATUS.closed) {
			alertStaff({
				color: DISCORD_COLORS.closed,
				description: result.message,
				ticketNumber: result.number,
				title: `${result.name} #${result.number} Closed: ${result.subject} (${result.category})`,
			});
			// Only staff close with a reply: an answered ticket pays (#1164).
			await adminXpForReport(result.number, actor.userId, { answered: true });
		}
		if (tellOwner) {
			emailTicketReply({
				appeal: false,
				closed: status === TICKET_STATUS.closed,
				message,
				ownerId: result.ownerId,
				replyId: result.replyId,
				staffName: actor.name,
				subject: result.subject,
				ticketNumber: result.number,
			});
		}
	};
	return { after, result };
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
	opts: ReplyOptions = {}
) {
	const { after, result } = await withTransaction((session) =>
		storeTicketReply(number, actor, message, { ...opts, session })
	);
	await after();
	return {
		number: result.number,
		replyId: result.replyId,
		status: result.status,
		statusLabel: statusLabel(result.status),
	};
}

/**
 * The stored part of `closeTicket`, in the transaction of the caller, who runs
 * the answer once it is committed; null when it was closed already.
 */
export async function storeTicketClose(
	number: number,
	actor: Actor,
	{
		asStaff = false,
		seen,
		session,
	}: {
		asStaff?: boolean;
		/** The player's answers on the page (`assertAllRead`). */
		seen?: number | undefined;
		session: ClientSession;
	}
): Promise<AfterCommit | null> {
	const { store, ticket } = await loadTicketFor(
		number,
		actor,
		asStaff,
		session
	);
	if (asStaff && ticket.status !== TICKET_STATUS.closed) {
		await assertAllRead(store, ticket._id, seen, session);
	}
	const res = await store.records.updateOne(
		{ _id: ticket._id, status: { $ne: TICKET_STATUS.closed } },
		{ $set: { status: TICKET_STATUS.closed } },
		{ session }
	);
	if (res.modifiedCount === 0) {
		return null;
	}
	if (asStaff && tellsAuthor(ticket, actor.userId)) {
		await notifyUser(
			ticket.userId,
			ticketClosedNotification(ticket.number, store.name),
			session
		);
		await queueTicketRelay(ticket, { kind: "closed" }, session, store.name);
	}
	return async () => {
		alertStaff({
			color: DISCORD_COLORS.closed,
			description: ticket.message,
			ticketNumber: ticket.number,
			title: `${store.name} #${ticket.number} Closed: ${ticket.subject} (${ticket.category})`,
		});
		await adminXpForReport(ticket.number, asStaff ? actor.userId : null, {
			answered: ticket.status === TICKET_STATUS.supportReply,
		});
	};
}

/** Close (status 0). Idempotent: closing a closed ticket is a no-op (no duplicate notification). */
export async function closeTicket(
	number: number,
	actor: Actor,
	opts: { asStaff?: boolean; seen?: number | undefined } = {}
) {
	const after = await withTransaction((session) =>
		storeTicketClose(number, actor, { ...opts, session })
	);
	await after?.();
	return {
		number,
		status: TICKET_STATUS.closed,
		statusLabel: statusLabel(TICKET_STATUS.closed),
	};
}
