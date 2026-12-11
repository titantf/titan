// Facet counts of the staff ticket queues: per queue (open tickets), per
// group, category and status of the current queue, and per map in the Maps
// queue. Each facet applies every filter except its own.
import type {
	TicketFacet,
	TicketGroupId,
	TicketQueue,
} from "@hype/contracts/support-queues";
import {
	TICKET_QUEUE_LABELS,
	TICKET_QUEUES,
	TICKET_STATUS_FILTER_LABELS,
	UNKNOWN_MAP,
	UNKNOWN_MAP_LABEL,
} from "@hype/contracts/support-queues";
import { SupportTicketModel, TICKET_STATUS } from "@hype/db";

import {
	categoryGroup,
	categoryQueue,
	groupLabel,
	queueGroups,
} from "./categories";
import { mapKeyExpression } from "./ticket-maps";
import type { StatusParam } from "./ticket-query";
import { statusBucket, statusFilter } from "./ticket-query";

type Filter = Record<string, unknown>;

/** Ticket count per (category, status) pair. */
interface CategoryStatusRow {
	category: string;
	count: number;
	status: number;
}

/** Status sections, in triage order. */
export const STATUS_SECTIONS = ["needs-reply", "waiting", "closed"] as const;

async function countByCategoryStatus(
	match: Filter
): Promise<CategoryStatusRow[]> {
	const rows = await SupportTicketModel.aggregate<{
		_id: { category: string; status: number };
		count: number;
	}>([
		{ $match: match },
		{
			$group: {
				_id: { category: "$category", status: "$status" },
				count: { $sum: 1 },
			},
		},
	]);
	return rows.map((r) => ({
		category: r._id.category,
		count: r.count,
		status: r._id.status,
	}));
}

/** Does a legacy status pass the status filter? */
function statusMatches(status: StatusParam, value: number): boolean {
	if (status === "all") {
		return true;
	}
	if (status === "open") {
		return value !== TICKET_STATUS.closed;
	}
	return statusBucket(value) === status;
}

const sum = (rows: CategoryStatusRow[]) =>
	rows.reduce((n, r) => n + r.count, 0);

const byCountThenKey = (a: TicketFacet, b: TicketFacet) =>
	b.count - a.count || a.key.localeCompare(b.key);

export interface FacetSelection {
	category: string | null;
	group: TicketGroupId | null;
	status: StatusParam;
}

/**
 * Group, category and status facets plus the list total, from one
 * aggregation over the queue (search and map filters applied, the group,
 * category and status filters applied in memory per facet).
 */
export async function categoryStatusFacets(
	queue: TicketQueue,
	match: Filter,
	selection: FacetSelection
) {
	const rows = await countByCategoryStatus(match);
	const inGroup = (r: CategoryStatusRow) =>
		!selection.group || categoryGroup(r.category) === selection.group;
	const inCategory = (r: CategoryStatusRow) =>
		!selection.category || r.category === selection.category;
	const inStatus = (r: CategoryStatusRow) =>
		statusMatches(selection.status, r.status);

	const statusRows = rows.filter((r) => inGroup(r) && inCategory(r));
	const statuses: TicketFacet[] = STATUS_SECTIONS.map((key) => ({
		count: sum(statusRows.filter((r) => statusBucket(r.status) === key)),
		key,
		label: TICKET_STATUS_FILTER_LABELS[key],
	}));

	const groupRows = rows.filter(inStatus);
	const groups: TicketFacet[] = queueGroups(queue).map((key) => ({
		count: sum(groupRows.filter((r) => categoryGroup(r.category) === key)),
		key,
		label: groupLabel(key),
	}));

	const perCategory = new Map<string, number>();
	for (const r of rows.filter((x) => inStatus(x) && inGroup(x))) {
		perCategory.set(r.category, (perCategory.get(r.category) ?? 0) + r.count);
	}
	const categories: TicketFacet[] = [...perCategory]
		.map(([key, count]) => ({ count, key, label: key }))
		.sort(byCountThenKey);

	const total = sum(
		rows.filter((r) => inStatus(r) && inGroup(r) && inCategory(r))
	);
	return { categories, groups, statuses, total };
}

/** Tickets per map, worst first, "Unknown map" last. */
export async function mapFacet(match: Filter): Promise<TicketFacet[]> {
	const rows = await SupportTicketModel.aggregate<{
		_id: string;
		count: number;
	}>([
		{ $match: match },
		{ $group: { _id: mapKeyExpression, count: { $sum: 1 } } },
	]);
	const facets = rows.map((r) => ({
		count: r.count,
		key: r._id,
		label: r._id === UNKNOWN_MAP ? UNKNOWN_MAP_LABEL : r._id,
	}));
	const known = facets
		.filter((f) => f.key !== UNKNOWN_MAP)
		.sort(byCountThenKey);
	return [...known, ...facets.filter((f) => f.key === UNKNOWN_MAP)];
}

/** Tickets that are not closed, per queue (the Support / Maps switch). */
export async function openPerQueue(): Promise<TicketFacet[]> {
	const rows = await SupportTicketModel.aggregate<{
		_id: string;
		count: number;
	}>([
		{ $match: statusFilter("open") },
		{ $group: { _id: "$category", count: { $sum: 1 } } },
	]);
	const counts = new Map<TicketQueue, number>();
	for (const r of rows) {
		const queue = categoryQueue(r._id);
		counts.set(queue, (counts.get(queue) ?? 0) + r.count);
	}
	return TICKET_QUEUES.map((key) => ({
		count: counts.get(key) ?? 0,
		key,
		label: TICKET_QUEUE_LABELS[key],
	}));
}
