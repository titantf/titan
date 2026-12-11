// Query of GET /api/support/admin/tickets (staff ticket queues).
import {
	TICKET_GROUP_BYS,
	TICKET_GROUP_IDS,
	TICKET_QUEUES,
	TICKET_SORTS,
	TICKET_STATUS_FILTERS,
} from "@hype/contracts/support-queues";
import { pageQuerySchema } from "@hype/db/lib/pagination";
import { z } from "zod";

export const ticketQueueQuery = pageQuerySchema.extend({
	category: z.string().max(100).optional().describe("Exact ticket category"),
	group: z.enum(TICKET_GROUP_IDS).optional().describe("Category group"),
	groupBy: z
		.enum(TICKET_GROUP_BYS)
		.optional()
		.describe("Section the list (map: Maps queue only); default none"),
	map: z
		.string()
		.max(100)
		.optional()
		.describe('Map name from the subject, or "(unknown)" (Maps queue only)'),
	q: z.string().max(100).optional().describe("Subject, category or #number"),
	queue: z.enum(TICKET_QUEUES).optional().describe("Default support"),
	sort: z
		.enum(TICKET_SORTS)
		.optional()
		.describe("Default waiting for needs-reply, newest otherwise"),
	status: z
		.enum([...TICKET_STATUS_FILTERS, "open"])
		.optional()
		.describe("Default needs-reply; open = not closed (older clients)"),
});
