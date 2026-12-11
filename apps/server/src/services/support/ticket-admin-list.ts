// Staff ticket list: the queues (legacy admin tickets.php, split into a
// Support and a Maps queue) with filters, sorts, grouping and facet counts.
// The rows are the shared list rows of ./ticket-list.
// GET /api/support/admin/tickets → AdminTicketList (@hype/contracts/support-queues).
import type {
	TicketGroupBy,
	TicketGroupId,
	TicketQueue,
	TicketSort,
} from "@hype/contracts/support-queues";
import { defaultTicketSort } from "@hype/contracts/support-queues";
import { SupportTicketModel } from "@hype/db";
import { pageResult, parsePage } from "@hype/db/lib/pagination";

import { categoryGroup, groupQueue, queueGroups } from "./categories";
import type { ObjectIdType } from "./mongo";
import { loadPeople, personOrUnknown } from "./people";
import {
	categoryStatusFacets,
	mapFacet,
	openPerQueue,
	STATUS_SECTIONS,
} from "./ticket-facets";
import type { TicketListDoc } from "./ticket-list";
import { TICKET_LIST_FIELDS, toListItem } from "./ticket-list";
import { parseTicketMap } from "./ticket-maps";
import type { StatusParam } from "./ticket-query";
import {
	ACTIVITY_STAGE,
	allOf,
	categoryFilter,
	groupFilter,
	mapFilter,
	orderStages,
	queueFilter,
	searchFilter,
	statusFilter,
} from "./ticket-query";

export interface TicketQueueInput {
	category?: string;
	group?: TicketGroupId;
	groupBy?: TicketGroupBy;
	limit?: number;
	map?: string;
	page?: number;
	q?: string;
	queue?: TicketQueue;
	sort?: TicketSort;
	/** `open` = not closed (the filter before queues existed). */
	status?: StatusParam;
}

/** Defaults applied; map filters and grouping only exist in the Maps queue. */
export function resolveTicketQuery(input: TicketQueueInput) {
	const queue = input.queue ?? "support";
	const status = input.status ?? "needs-reply";
	const maps = queue === "maps";
	const groupBy = input.groupBy === "map" && !maps ? "none" : input.groupBy;
	return {
		category: input.category?.trim() || null,
		group: input.group ?? null,
		groupBy: groupBy ?? "none",
		map: maps ? input.map?.trim().toLowerCase() || null : null,
		q: input.q?.trim() || null,
		queue,
		sort: input.sort ?? defaultTicketSort(status === "open" ? "all" : status),
		status,
	};
}

interface QueueDoc extends TicketListDoc {
	activityAt: Date;
	section?: string;
}

export async function listQueueTickets(input: TicketQueueInput) {
	const query = resolveTicketQuery(input);
	const { page, limit, skip } = parsePage(input, { defaultLimit: 25 });
	const queue = queueFilter(query.queue);
	const search = searchFilter(query.q);
	const status = statusFilter(query.status);
	const group = query.group ? groupFilter(query.group) : {};
	const category = categoryFilter(query.category);
	const map = mapFilter(query.map);

	const [facets, maps, queues] = await Promise.all([
		categoryStatusFacets(query.queue, allOf(queue, search, map), query),
		query.queue === "maps"
			? mapFacet(allOf(queue, search, status, group, category))
			: Promise.resolve(null),
		openPerQueue(),
	]);

	const sectionOrder: Record<TicketGroupBy, readonly string[]> = {
		group: queueGroups(query.queue),
		map: (maps ?? []).map((m) => m.key),
		none: [],
		status: STATUS_SECTIONS,
	};
	const docs = await SupportTicketModel.aggregate<QueueDoc>([
		{ $match: allOf(queue, search, status, group, category, map) },
		...orderStages(query.sort, query.groupBy, sectionOrder[query.groupBy]),
		{ $skip: skip },
		{ $limit: limit },
		ACTIVITY_STAGE,
		{ $project: { ...TICKET_LIST_FIELDS, activityAt: 1, section: 1 } },
	]);
	const people = await loadPeople(docs.map((d) => d.userId as ObjectIdType));
	const items = docs.map((d) => {
		const ticketGroup = categoryGroup(d.category);
		return {
			...toListItem(d),
			activityAt: d.activityAt,
			group: ticketGroup,
			map: parseTicketMap(d.subject),
			owner: personOrUnknown(people, d.userId),
			queue: groupQueue(ticketGroup),
			section: d.section ?? null,
		};
	});
	return {
		...pageResult(items, facets.total, { limit, page }),
		facets: {
			categories: facets.categories,
			groups: facets.groups,
			maps,
			statuses: facets.statuses,
		},
		openCount: queues.reduce((n, q) => n + q.count, 0),
		query,
		queues,
	};
}
