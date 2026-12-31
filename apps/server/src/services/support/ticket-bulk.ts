// Staff bulk actions on support tickets (#785): close, reopen, assign, set the
// priority or status, add a tag, delete. POST /api/support/admin/tickets/bulk.
//
// Each ticket is checked and changed on its own (its own transaction), so one
// ticket that cannot be changed never holds back the rest: the answer lists
// what changed and what was skipped, and why. Every changed ticket leaves its
// own row in the staff log. Deleting needs admin, checked per ticket; a
// ticket that other records point at (a report, an application, an order, a
// ban review) is never deleted, only closed.
import { hasRole, staffRoleQuery } from "@hype/auth";
import type { TicketSource } from "@hype/contracts/support";
import {
	normalizeTicketTag,
	TICKET_BULK_MAX,
	TICKET_PRIORITY_LABELS,
	TICKET_TAG_MAX,
	type TicketAssignee,
	type TicketBulkInput,
	type TicketBulkResult,
	type TicketBulkStatus,
	type TicketPriority,
} from "@hype/contracts/support-bulk";
import {
	BanReviewModel,
	SponsorshipRequestModel,
	StaffApplicationModel,
	StartupOrderModel,
	SupportRelayModel,
	SupportReplyModel,
	SupportReportModel,
	SupportTicketModel,
	SupportTopicModel,
	TICKET_STATUS,
	UserModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logEvent } from "../../lib/request-log";
import { logStaffAction, type StaffActor } from "../admin/logs";
import { adminXpReportsReopened } from "../admin-xp/hooks-site";
import { REAL_TICKET } from "./cases";
import { alertStaff, DISCORD_COLORS } from "./discord";
import { SupportError } from "./errors";
import type { ClientSession, ObjectIdType } from "./mongo";
import { notifyUser } from "./notify";
import { queueTicketRelay } from "./relays";
import { resolveTicketQuery } from "./ticket-admin-list";
import { dropStoredFiles, type StoredAttachment } from "./ticket-attachments";
import { statusLabel } from "./ticket-list";
import {
	allOf,
	categoryFilter,
	groupFilter,
	ownerFilter,
	queueFilter,
	searchFilter,
	statusFilter,
} from "./ticket-query";
import { tellsAuthor, ticketClosedNotification } from "./ticket-replies";

/** Who runs the action (resolved by the route from the session). */
export interface BulkActor {
	name: string;
	role: string;
	steamId?: string | null;
	userId: string;
}

/** The ticket fields the checks and changes read. */
interface TicketDoc {
	_id: ObjectIdType;
	assigneeId?: ObjectIdType | null;
	attachments?: StoredAttachment[] | null;
	category: string;
	message?: string;
	number: number;
	priority?: string | null;
	ref?: { id?: string | null; type?: string | null } | null;
	source?: TicketSource | null;
	status: number;
	steamId?: string | null;
	subject: string;
	tags?: string[] | null;
	userId: ObjectIdType;
}

/** One ticket's outcome: the staff log line, or why it was left alone. */
type Step = { done: string; files?: StoredAttachment[] } | { skip: string };

const bulkError = (code: string, message: string) =>
	new SupportError(400, code, message);

/** The tickets the action is for, newest first, at most TICKET_BULK_MAX. */
export async function bulkTargets(input: TicketBulkInput): Promise<number[]> {
	if (input.numbers) {
		const numbers = [...new Set(input.numbers)];
		if (numbers.length === 0 || numbers.length > TICKET_BULK_MAX) {
			throw bulkError(
				"BULK_SIZE",
				`Pick 1 to ${TICKET_BULK_MAX} tickets for one action.`
			);
		}
		return numbers;
	}
	// "Select all matching": the same filter as the staff list shows.
	const query = resolveTicketQuery({
		category: input.filter?.category,
		group: input.filter?.group,
		q: input.filter?.q,
		queue: input.filter?.queue,
		status: input.filter?.status,
		user: input.filter?.user,
	});
	const match = allOf(
		queueFilter(query.queue),
		query.group ? groupFilter(query.group) : {},
		categoryFilter(query.category),
		searchFilter(query.q),
		statusFilter(query.status),
		ownerFilter(query.user)
	);
	const docs = await SupportTicketModel.find(match, { number: 1 })
		.sort({ number: -1 })
		.limit(TICKET_BULK_MAX + 1)
		.lean<{ number: number }[]>();
	if (docs.length === 0) {
		throw bulkError("BULK_SIZE", "No ticket matches this filter.");
	}
	if (docs.length > TICKET_BULK_MAX) {
		throw bulkError(
			"BULK_SIZE",
			`More than ${TICKET_BULK_MAX} tickets match. Narrow the search first.`
		);
	}
	return docs.map((d) => d.number);
}

/** Staff members a ticket can be assigned to, by name. */
export async function listAssignees(): Promise<TicketAssignee[]> {
	const users = await UserModel.find(
		{ role: staffRoleQuery() },
		{ image: 1, name: 1, role: 1 }
	)
		.sort({ name: 1 })
		.limit(500)
		.lean<
			{ _id: ObjectIdType; image?: string | null; name: string; role: string }[]
		>();
	return users.map((u) => ({
		avatar: u.image ?? "",
		id: String(u._id),
		name: u.name,
		role: u.role,
	}));
}

/** The assignee of an "assign" action, checked once: must be staff. */
async function resolveAssignee(
	assigneeId: string | null
): Promise<{ id: string; name: string } | null> {
	if (assigneeId === null) {
		return null;
	}
	const user = await UserModel.findById(assigneeId, { name: 1, role: 1 }).lean<{
		name: string;
		role?: string | null;
	}>();
	if (!(user && hasRole(user.role, "mod"))) {
		throw bulkError(
			"ASSIGNEE_NOT_STAFF",
			"Tickets can only be assigned to a staff member."
		);
	}
	return { id: assigneeId, name: user.name };
}

/** Why this ticket may not be deleted, or null. */
async function deleteBlocker(
	actor: BulkActor,
	t: TicketDoc,
	session: ClientSession
): Promise<string | null> {
	if (!hasRole(actor.role, "admin")) {
		return "only admins can delete tickets";
	}
	if (t.ref?.type) {
		return `linked to a ${t.ref.type.replace("_", " ")}, close it instead`;
	}
	const byTicket = { ticketId: t._id };
	const [report, application, sponsorship, order, review] = await Promise.all([
		SupportReportModel.exists(byTicket).session(session),
		StaffApplicationModel.exists(byTicket).session(session),
		SponsorshipRequestModel.exists(byTicket).session(session),
		StartupOrderModel.exists(byTicket).session(session),
		BanReviewModel.exists({ ticketNumber: t.number }).session(session),
	]);
	if (report || application || sponsorship || order || review) {
		return "linked to a report, application, order or ban review, close it instead";
	}
	return null;
}

const setOn = (
	t: TicketDoc,
	update: Record<string, unknown>,
	s: ClientSession
) => SupportTicketModel.updateOne({ _id: t._id }, update, { session: s });

async function closeStep(
	actor: BulkActor,
	t: TicketDoc,
	n: string,
	session: ClientSession
): Promise<Step> {
	if (t.status === TICKET_STATUS.closed) {
		return { skip: "already closed" };
	}
	await setOn(t, { $set: { status: TICKET_STATUS.closed } }, session);
	if (tellsAuthor(t, actor.userId)) {
		await notifyUser(t.userId, ticketClosedNotification(t.number), session);
		await queueTicketRelay(t, { kind: "closed" }, session);
	}
	return { done: `closed ${n}` };
}

async function statusStep(
	t: TicketDoc,
	n: string,
	status: TicketBulkStatus,
	session: ClientSession
): Promise<Step> {
	if (t.status === TICKET_STATUS.closed) {
		return { skip: "closed, reopen it first" };
	}
	const waiting = status === "waiting";
	if ((t.status === TICKET_STATUS.supportReply) === waiting) {
		return { skip: `already ${statusLabel(t.status).toLowerCase()}` };
	}
	const next = waiting ? TICKET_STATUS.supportReply : TICKET_STATUS.open;
	await setOn(t, { $set: { status: next } }, session);
	return { done: `set ${n} to ${statusLabel(next)}` };
}

async function assignStep(
	t: TicketDoc,
	n: string,
	assignee: { id: string; name: string } | null,
	session: ClientSession
): Promise<Step> {
	const current = t.assigneeId ? String(t.assigneeId) : null;
	if (current === (assignee?.id ?? null)) {
		return { skip: assignee ? `already ${assignee.name}'s` : "nobody on it" };
	}
	if (!assignee) {
		await setOn(t, { $unset: { assigneeId: 1 } }, session);
		return { done: `unassigned ${n}` };
	}
	await setOn(t, { $set: { assigneeId: assignee.id } }, session);
	return { done: `assigned ${n} to ${assignee.name}` };
}

async function priorityStep(
	t: TicketDoc,
	n: string,
	priority: TicketPriority,
	session: ClientSession
): Promise<Step> {
	if ((t.priority ?? "normal") === priority) {
		return { skip: `already ${priority}` };
	}
	await setOn(
		t,
		priority === "normal"
			? { $unset: { priority: 1 } }
			: { $set: { priority } },
		session
	);
	return {
		done: `set the priority of ${n} to ${TICKET_PRIORITY_LABELS[priority]}`,
	};
}

async function tagStep(
	t: TicketDoc,
	n: string,
	tag: string | null,
	session: ClientSession
): Promise<Step> {
	const tags = t.tags ?? [];
	if (!tag || tags.includes(tag)) {
		return { skip: "already tagged" };
	}
	if (tags.length >= TICKET_TAG_MAX) {
		return { skip: `has ${TICKET_TAG_MAX} tags` };
	}
	await setOn(t, { $addToSet: { tags: tag } }, session);
	return { done: `tagged ${n} "${tag}"` };
}

async function deleteStep(
	actor: BulkActor,
	t: TicketDoc,
	n: string,
	session: ClientSession
): Promise<Step> {
	const blocker = await deleteBlocker(actor, t, session);
	if (blocker) {
		return { skip: blocker };
	}
	await SupportReplyModel.deleteMany({ ticketId: t._id }, { session });
	await SupportRelayModel.deleteMany({ ticketId: t._id }, { session });
	await SupportTopicModel.deleteOne({ ticketId: t._id }, { session });
	await SupportTicketModel.deleteOne({ _id: t._id }, { session });
	return {
		done: `deleted ${n} "${t.subject}" (${t.category})`,
		files: t.attachments ?? [],
	};
}

/**
 * Whether the player answered after the staff list showed this ticket. An
 * answer that is stored at this very moment writes the same ticket, so one of
 * the two transactions runs again and sees the other.
 */
async function answeredSince(
	input: TicketBulkInput,
	t: TicketDoc,
	session: ClientSession
): Promise<boolean> {
	const shown = input.shown?.[t.number];
	if (!shown || (input.action !== "close" && input.action !== "delete")) {
		return false;
	}
	const answer = await SupportReplyModel.exists({
		createdAt: { $gt: new Date(shown) },
		staff: { $ne: true },
		ticketId: t._id,
	}).session(session);
	return answer !== null;
}

/** Check and change one ticket inside its transaction. */
function stepFor(
	actor: BulkActor,
	input: TicketBulkInput,
	assignee: { id: string; name: string } | null,
	tag: string | null,
	t: TicketDoc,
	session: ClientSession
): Promise<Step> {
	const n = `ticket #${t.number}`;
	switch (input.action) {
		case "close":
			return closeStep(actor, t, n, session);
		case "reopen":
			if (t.status !== TICKET_STATUS.closed) {
				return Promise.resolve({ skip: "not closed" });
			}
			return setOn(
				t,
				{ $set: { reopenedAt: new Date(), status: TICKET_STATUS.open } },
				session
			).then(() => ({ done: `reopened ${n}` }));
		case "status":
			return statusStep(t, n, input.status, session);
		case "assign":
			return assignStep(t, n, assignee, session);
		case "priority":
			return priorityStep(t, n, input.priority, session);
		case "tag":
			return tagStep(t, n, tag, session);
		default:
			return deleteStep(actor, t, n, session);
	}
}

/** Check, change and log one ticket, in its own transaction. */
function changeTicket(
	number: number,
	staff: StaffActor,
	input: TicketBulkInput,
	change: (t: TicketDoc, session: ClientSession) => Promise<Step>
): Promise<Step> {
	return withTransaction(async (session): Promise<Step> => {
		const t = await SupportTicketModel.findOne({
			// An old ban appeal or bug report is its copy in its own section
			// now (#1629).
			...REAL_TICKET,
			number,
		})
			.session(session)
			.lean<TicketDoc>();
		if (!t) {
			return { skip: "not found" };
		}
		if (await answeredSince(input, t, session)) {
			return { skip: "has a new answer from the player, read it first" };
		}
		const out = await change(t, session);
		if ("done" in out) {
			await logStaffAction(staff, `${out.done} (bulk)`, { session });
		}
		return out;
	});
}

/**
 * An error on one ticket stops the action there. The tickets changed before it
 * stay changed, so the answer still lists them, with the ticket that failed
 * and the ones not tried as skipped. With nothing changed yet it is an
 * ordinary error.
 */
function stopAt(
	result: TicketBulkResult,
	[failed, ...rest]: number[],
	error: unknown
): void {
	if (failed === undefined || result.changed.length === 0) {
		throw error;
	}
	logEvent(
		"warn",
		{ action: "support.ticket_bulk_stopped", number: failed },
		error
	);
	result.skipped.push(
		{ number: failed, why: "hit an error, check it and try again" },
		...rest.map((number) => ({ number, why: "not tried after an error" }))
	);
}

/** Run one bulk action; per ticket: checked, changed, logged. */
export async function bulkTickets(
	actor: BulkActor,
	input: TicketBulkInput
): Promise<TicketBulkResult> {
	const numbers = await bulkTargets(input);
	const assignee =
		input.action === "assign" ? await resolveAssignee(input.assigneeId) : null;
	const tag = input.action === "tag" ? normalizeTicketTag(input.tag) : null;
	if (input.action === "tag" && !tag) {
		throw bulkError(
			"TAG_INVALID",
			"Use letters, numbers and dashes for a tag."
		);
	}
	const staff: StaffActor = {
		id: actor.userId,
		name: actor.name,
		steamId: actor.steamId ?? null,
	};
	const result: TicketBulkResult = { changed: [], skipped: [] };
	const files: StoredAttachment[] = [];
	for (const [at, number] of numbers.entries()) {
		let step: Step;
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one transaction per ticket, in order
			step = await changeTicket(number, staff, input, (t, session) =>
				stepFor(actor, input, assignee, tag, t, session)
			);
		} catch (error) {
			stopAt(result, numbers.slice(at), error);
			break;
		}
		if ("skip" in step) {
			result.skipped.push({ number, why: step.skip });
			continue;
		}
		result.changed.push(number);
		files.push(...(step.files ?? []));
	}
	if (files.length > 0) {
		await dropStoredFiles(files);
	}
	if (input.action === "reopen") {
		// A reopened report was not handled after all (#1164).
		await adminXpReportsReopened(result.changed, "reopened by staff");
	}
	if (input.action === "close" && result.changed.length > 0) {
		alertStaff({
			color: DISCORD_COLORS.closed,
			description: `Tickets ${result.changed.map((x) => `#${x}`).join(", ")}`,
			title: `${actor.name} closed ${result.changed.length} tickets at once`,
		});
	}
	return result;
}
