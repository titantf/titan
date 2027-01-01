// Staff bulk actions on support tickets: POST /api/support/admin/tickets/bulk
// (server: apps/server/src/services/support/ticket-bulk.ts) and the staff a
// ticket can be assigned to (GET /api/support/admin/tickets/assignees).
// Zod-free: the admin ticket list imports these into client components.
import type {
	TicketGroupId,
	TicketQueue,
	TicketStatusFilter,
} from "./support-queues";

/** What staff can do to many tickets at once. */
export const TICKET_BULK_ACTIONS = [
	"close",
	"reopen",
	"assign",
	"priority",
	"status",
	"tag",
	"delete",
] as const;
export type TicketBulkAction = (typeof TICKET_BULK_ACTIONS)[number];

/** Most tickets one bulk action may touch (a page, or every match of a filter). */
export const TICKET_BULK_MAX = 500;

/** Ticket priority; a ticket without one is "normal". */
export const TICKET_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];
export const TICKET_PRIORITY_LABELS: Record<TicketPriority, string> = {
	high: "High",
	low: "Low",
	normal: "Normal",
	urgent: "Urgent",
};

/** Statuses the bulk "Set status" action can set (closing is "close"). */
export const TICKET_BULK_STATUSES = ["needs-reply", "waiting"] as const;
export type TicketBulkStatus = (typeof TICKET_BULK_STATUSES)[number];

/** Tags: lower case words joined by dashes, at most this many per ticket. */
export const TICKET_TAG_MAX = 10;
export const TICKET_TAG_MAX_LENGTH = 32;
export const TICKET_TAG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const NOT_TAG_CHARS = /[^a-z0-9]+/g;
const EDGE_DASHES = /^-+|-+$/g;
const END_DASHES = /-+$/;

/** "Bug report!" → "bug-report"; null when nothing usable is left. */
export function normalizeTicketTag(raw: string): string | null {
	const tag = raw
		.trim()
		.toLowerCase()
		.replace(NOT_TAG_CHARS, "-")
		.replace(EDGE_DASHES, "")
		.slice(0, TICKET_TAG_MAX_LENGTH)
		.replace(END_DASHES, "");
	return TICKET_TAG_PATTERN.test(tag) ? tag : null;
}

/** The list filter "select all matching" stands for (the admin list's query). */
export interface TicketBulkFilter {
	/** One category by its full name (#534). */
	category?: string;
	/** Category group the list is narrowed to (#983). */
	group?: TicketGroupId;
	q?: string;
	/** The queue the list shows; Support when left out (#857). */
	queue?: TicketQueue;
	status?: TicketStatusFilter | "open";
	/** Tickets of one player (user id). */
	user?: string;
}

/** Which tickets: picked numbers, or every ticket the filter matches. */
export type TicketBulkTarget =
	| {
			filter?: never;
			listedAt?: never;
			numbers: number[];
			/**
			 * When each picked ticket last changed on the list (its last reply, or
			 * its creation), by number. Close, delete and "waiting" skip a ticket
			 * with a newer answer of the player.
			 */
			shown?: Record<string, string>;
	  }
	| {
			filter: TicketBulkFilter;
			/**
			 * When the list was loaded. Close, delete and "waiting" skip a ticket
			 * the player opened or answered after it.
			 */
			listedAt?: string;
			numbers?: never;
			shown?: never;
	  };

export type TicketBulkInput = TicketBulkTarget &
	(
		| { action: "close" | "reopen" | "delete" }
		| { action: "assign"; assigneeId: string | null }
		| { action: "priority"; priority: TicketPriority }
		| { action: "status"; status: TicketBulkStatus }
		| { action: "tag"; tag: string }
	);

export interface TicketBulkSkip {
	number: number;
	why: string;
}

export interface TicketBulkResult {
	/** Numbers of the tickets the action changed (one audit row each). */
	changed: number[];
	/** Tickets left as they were, with the reason. */
	skipped: TicketBulkSkip[];
}

/** A staff member a ticket can be assigned to. */
export interface TicketAssignee {
	avatar: string;
	id: string;
	name: string;
	role: string;
}
