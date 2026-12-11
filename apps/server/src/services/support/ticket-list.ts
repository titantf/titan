// Ticket list rows (user and staff lists) and the user's own ticket list
// (legacy tickets.php), with list search over subject, category and number.
import type { TicketStatus } from "@hype/db";
import {
	SupportTicketModel,
	TICKET_STATUS,
	TICKET_STATUS_LABELS,
} from "@hype/db";
import { parsePage } from "@hype/db/lib/pagination";

import {
	LIST_SEARCH_MAX_TIME_MS,
	rowWordsFilter,
	searchWords,
	underSearchCap,
} from "../core/list-search";
import type { ObjectIdType } from "./mongo";

export const statusLabel = (status: number): string =>
	TICKET_STATUS_LABELS[status as TicketStatus] ?? "Closed";

export const TICKET_LIST_FIELDS = {
	category: 1,
	createdAt: 1,
	lastReplyAt: 1,
	number: 1,
	replyCount: 1,
	status: 1,
	subject: 1,
	userId: 1,
} as const;

export interface TicketListDoc {
	_id: ObjectIdType;
	category: string;
	createdAt: Date;
	lastReplyAt?: Date;
	number: number;
	replyCount?: number;
	status: number;
	subject: string;
	userId: ObjectIdType;
}

export const toListItem = (t: TicketListDoc) => ({
	category: t.category,
	createdAt: t.createdAt,
	id: String(t._id),
	lastReplyAt: t.lastReplyAt ?? null,
	number: t.number,
	replyCount: t.replyCount ?? 0,
	status: t.status,
	statusLabel: statusLabel(t.status),
	subject: t.subject,
});

/** Fields of a ticket a search looks in (plus its number). */
const SEARCH_FIELDS = ["subject", "category"] as const;

/**
 * Own tickets, ORDER BY status DESC, id DESC (legacy). `q` keeps the tickets
 * whose subject, category or number holds every word; the user's own tickets
 * bound the scan.
 */
export async function listUserTickets(
	userId: string,
	query: {
		page?: number;
		limit?: number;
		status?: "open" | "closed";
		q?: string;
	}
) {
	const { page, limit, skip } = parsePage(query, { defaultLimit: 25 });
	const words = searchWords(query.q);
	const filter: Record<string, unknown> = {
		userId,
		...rowWordsFilter(words, { fields: SEARCH_FIELDS, numberField: "number" }),
	};
	if (query.status === "open") {
		filter.status = { $ne: TICKET_STATUS.closed };
	} else if (query.status === "closed") {
		filter.status = TICKET_STATUS.closed;
	}
	const [docs, total] = await underSearchCap(words, () =>
		Promise.all([
			SupportTicketModel.find(filter, TICKET_LIST_FIELDS)
				.sort({ status: -1, number: -1 })
				.skip(skip)
				.limit(limit)
				.maxTimeMS(LIST_SEARCH_MAX_TIME_MS)
				.lean<TicketListDoc[]>(),
			SupportTicketModel.countDocuments(filter).maxTimeMS(
				LIST_SEARCH_MAX_TIME_MS
			),
		])
	);
	return {
		items: docs.map(toListItem),
		limit,
		page,
		pages: Math.max(1, Math.ceil(total / limit)),
		total,
	};
}
