// Staff ticket queues: GET /api/support/admin/tickets (server:
// apps/server/src/services/support/ticket-list.ts; the category registry that
// maps every category to a group and a queue lives in
// services/support/categories.ts). Zod-free: the admin page imports these
// constants into client components.
import type { PageResult } from "./pagination";
import type { TicketListItem } from "./support";

/** Support work and map work are separate queues (map bugs used to drown support). */
export const TICKET_QUEUES = ["support", "maps"] as const;
export type TicketQueue = (typeof TICKET_QUEUES)[number];
export const TICKET_QUEUE_LABELS: Record<TicketQueue, string> = {
	maps: "Maps",
	support: "Support",
};

/** Category groups, in display order; each belongs to one queue (registry). */
export const TICKET_GROUP_IDS = [
	"bugs",
	"reports",
	"exploits",
	"payments",
	"bans",
	"applications",
	"general",
	"map-bugs",
	"map-exploits",
	"map-requests",
] as const;
export type TicketGroupId = (typeof TICKET_GROUP_IDS)[number];

/**
 * Status filters over the legacy numeric statuses: Needs reply = Open (1) +
 * User Reply (3), Waiting on player = Support Reply (2), Closed = 0.
 */
export const TICKET_STATUS_FILTERS = [
	"needs-reply",
	"waiting",
	"closed",
	"all",
] as const;
export type TicketStatusFilter = (typeof TICKET_STATUS_FILTERS)[number];
export const TICKET_STATUS_FILTER_LABELS: Record<TicketStatusFilter, string> = {
	all: "All",
	closed: "Closed",
	"needs-reply": "Needs reply",
	waiting: "Waiting on player",
};

export const TICKET_SORTS = [
	"waiting",
	"newest",
	"oldest",
	"activity",
	"replies",
] as const;
export type TicketSort = (typeof TICKET_SORTS)[number];
export const TICKET_SORT_LABELS: Record<TicketSort, string> = {
	activity: "Last activity",
	newest: "Newest",
	oldest: "Oldest",
	replies: "Most replies",
	waiting: "Waiting longest",
};

/** Waiting longest while triaging what needs a reply, newest everywhere else. */
export const defaultTicketSort = (status: TicketStatusFilter): TicketSort =>
	status === "needs-reply" ? "waiting" : "newest";

/** "map" is offered in the Maps queue only. */
export const TICKET_GROUP_BYS = ["none", "group", "status", "map"] as const;
export type TicketGroupBy = (typeof TICKET_GROUP_BYS)[number];
export const TICKET_GROUP_BY_LABELS: Record<TicketGroupBy, string> = {
	group: "Group",
	map: "Map",
	none: "No grouping",
	status: "Status",
};

/** Map facet key of tickets whose subject names no map (never a real map name). */
export const UNKNOWN_MAP = "(unknown)";
export const UNKNOWN_MAP_LABEL = "Unknown map";

/** One facet bucket: a filter value with the number of matching tickets. */
export interface TicketFacet {
	count: number;
	key: string;
	label: string;
}

export interface AdminTicketListItem extends TicketListItem {
	/** `lastReplyAt`, or `createdAt` for a ticket nobody answered yet. */
	activityAt: string;
	group: TicketGroupId;
	/** Map named by the subject (lower case), `null` when it names none. */
	map: string | null;
	queue: TicketQueue;
	/** Section key of the current "Group by" (a facet key), `null` without grouping. */
	section: string | null;
}

/** The filters the server applied (defaults resolved). */
export interface AdminTicketQuery {
	category: string | null;
	group: TicketGroupId | null;
	groupBy: TicketGroupBy;
	map: string | null;
	q: string | null;
	queue: TicketQueue;
	sort: TicketSort;
	/** `open` (not closed) is the filter of clients from before the queues. */
	status: TicketStatusFilter | "open";
}

export interface AdminTicketList extends PageResult<AdminTicketListItem> {
	/**
	 * Counts for the current queue. Each facet applies every filter except its
	 * own (groups ignore the group and category filters, categories ignore the
	 * category filter, statuses the status filter, maps the map filter).
	 */
	facets: {
		categories: TicketFacet[];
		groups: TicketFacet[];
		/** Worst first, "Unknown map" last; `null` outside the Maps queue. */
		maps: TicketFacet[] | null;
		/** needs-reply, waiting, closed. */
		statuses: TicketFacet[];
	};
	/** Tickets not closed, over every queue (kept for older clients). */
	openCount: number;
	query: AdminTicketQuery;
	/** Every queue with its number of tickets that are not closed. */
	queues: TicketFacet[];
}
