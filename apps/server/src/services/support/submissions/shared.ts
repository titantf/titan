// Shared: ticket-status join for "My Reports" / "My Sponsorships".
import { TICKET_STATUS } from "@hype/db";
import { cursorPage } from "@hype/db/lib/pagination";

import type { ObjectIdType } from "../mongo";
import { statusLabel, ticketStatusMap } from "../tickets";

/* --------------------------------- shared --------------------------------- */

interface IndexRow {
	_id: ObjectIdType;
	createdAt?: Date | null;
	ticketId: ObjectIdType;
	type: string;
}

/**
 * Cursor page of index rows (fetched with `limit + 1`, `_id` DESC) joined with
 * their ticket (number + status label, legacy "Pending" for 1).
 */
export async function withTicketStatus(docs: IndexRow[], limit: number) {
	const { items: rows, nextCursor } = cursorPage(docs, limit, (d) => ({
		id: d._id,
		v: String(d._id),
	}));
	const tickets = await ticketStatusMap(rows.map((r) => r.ticketId));
	const items = rows.map((r) => {
		const t = tickets.get(String(r.ticketId));
		const status = t?.status ?? TICKET_STATUS.closed;
		return {
			createdAt: r.createdAt ?? null,
			id: String(r._id),
			status,
			statusLabel:
				status === TICKET_STATUS.open ? "Pending" : statusLabel(status),
			ticketNumber: t?.number ?? null,
			type: r.type,
		};
	});
	return { items, nextCursor };
}
