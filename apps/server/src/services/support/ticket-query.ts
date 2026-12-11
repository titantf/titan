// Mongo filters, sort orders and section keys of the staff ticket queues. The
// category clauses are generated from the registry (./categories), so the
// queries and `categoryGroup()` always agree.
import type {
	TicketGroupBy,
	TicketGroupId,
	TicketQueue,
	TicketSort,
	TicketStatusFilter,
} from "@hype/contracts/support-queues";
import { TICKET_GROUP_IDS } from "@hype/contracts/support-queues";
import type { mongoose } from "@hype/db";
import { TICKET_STATUS } from "@hype/db";
import { escapeRegex } from "@hype/db/lib/text";
import type { GroupMembers } from "./categories";
import {
	FALLBACK_GROUP,
	FALLBACK_QUEUE,
	groupMembers,
	groupQueue,
	membersOf,
	queueGroups,
} from "./categories";
import { mapKeyExpression, mapSubjectFilter } from "./ticket-maps";

type Filter = Record<string, unknown>;

const prefixPattern = (prefix: string) =>
	new RegExp(`^${escapeRegex(prefix)}`, "u");
const patterns = (m: GroupMembers) => [
	...m.names,
	...m.prefixes.map(prefixPattern),
];

/** Groups that match by name (every group except the fallback). */
const NAMED_GROUPS = TICKET_GROUP_IDS.filter((g) => g !== FALLBACK_GROUP);

/** `category` clause of a group. The fallback group is "none of the others". */
export function groupFilter(group: TicketGroupId): Filter {
	if (group === FALLBACK_GROUP) {
		return { category: { $nin: patterns(membersOf(NAMED_GROUPS)) } };
	}
	return { category: { $in: patterns(groupMembers(group)) } };
}

/** `category` clause of a queue (the fallback queue holds unknown categories). */
export function queueFilter(queue: TicketQueue): Filter {
	if (queue === FALLBACK_QUEUE) {
		const others = TICKET_GROUP_IDS.filter((g) => groupQueue(g) !== queue);
		return { category: { $nin: patterns(membersOf(others)) } };
	}
	return { category: { $in: patterns(membersOf(queueGroups(queue))) } };
}

/** Legacy statuses behind each status filter ("all": none). */
export const STATUS_VALUES: Record<
	Exclude<TicketStatusFilter, "all">,
	number[]
> = {
	closed: [TICKET_STATUS.closed],
	"needs-reply": [TICKET_STATUS.open, TICKET_STATUS.userReply],
	waiting: [TICKET_STATUS.supportReply],
};

/** Status filter key of a legacy status. */
export function statusBucket(
	status: number
): Exclude<TicketStatusFilter, "all"> {
	if (status === TICKET_STATUS.closed) {
		return "closed";
	}
	return status === TICKET_STATUS.supportReply ? "waiting" : "needs-reply";
}

/** `open` is the pre-queue filter (anything not closed), still accepted. */
export type StatusParam = TicketStatusFilter | "open";

export function statusFilter(status: StatusParam): Filter {
	if (status === "all") {
		return {};
	}
	if (status === "open") {
		return { status: { $ne: TICKET_STATUS.closed } };
	}
	return { status: { $in: STATUS_VALUES[status] } };
}

const HASH_PREFIX = /^#/u;

/** Staff search: subject or category substring, or the ticket number ("#123"). */
export function searchFilter(q: string | null): Filter {
	const text = q?.trim();
	if (!text) {
		return {};
	}
	const asNumber = Number(text.replace(HASH_PREFIX, ""));
	return {
		$or: [
			{ subject: { $options: "i", $regex: escapeRegex(text) } },
			{ category: { $options: "i", $regex: escapeRegex(text) } },
			...(Number.isSafeInteger(asNumber) ? [{ number: asNumber }] : []),
		],
	};
}

export const mapFilter = (map: string | null): Filter =>
	map ? mapSubjectFilter(map) : {};

export const categoryFilter = (category: string | null): Filter =>
	category ? { category } : {};

/** AND of clauses, dropping empty ones. */
export function allOf(...clauses: Filter[]): Filter {
	const parts = clauses.filter((c) => Object.keys(c).length > 0);
	if (parts.length === 0) {
		return {};
	}
	return parts.length === 1 ? (parts[0] as Filter) : { $and: parts };
}

/* ------------------------------ sort + sections ----------------------------- */

/** Computed fields the sorts read (and the list returns as `activityAt`). */
const COMPUTED = {
	activityAt: { $ifNull: ["$lastReplyAt", "$createdAt"] },
	waitRank: {
		$cond: [{ $in: ["$status", STATUS_VALUES["needs-reply"]] }, 0, 1],
	},
} as const;

/** Sort keys after the section rank, in order; every order ends in the unique `number`. */
const SORTS: Record<TicketSort, [string, 1 | -1][]> = {
	activity: [
		["activityAt", -1],
		["number", -1],
	],
	newest: [["number", -1]],
	oldest: [["number", 1]],
	replies: [
		["replyCount", -1],
		["number", -1],
	],
	// Needs-reply tickets first, the one waiting longest on top.
	waiting: [
		["waitRank", 1],
		["activityAt", 1],
		["number", 1],
	],
};

const categoryIn = (m: GroupMembers) => ({
	$or: [
		{ $in: ["$category", m.names] },
		...m.prefixes.map((p) => ({
			$regexMatch: { input: "$category", regex: prefixPattern(p) },
		})),
	],
});

/** First matching case wins: nested `$cond`s ending in `fallback`. */
const firstMatch = (cases: [unknown, string][], fallback: string): unknown =>
	cases.reduceRight<unknown>(
		(otherwise, [test, value]) => ({ $cond: [test, value, otherwise] }),
		fallback
	);

/** Section key per grouping (the facet keys), as an aggregation expression. */
function sectionExpression(groupBy: Exclude<TicketGroupBy, "none">): unknown {
	if (groupBy === "group") {
		return firstMatch(
			NAMED_GROUPS.map((g) => [categoryIn(groupMembers(g)), g]),
			FALLBACK_GROUP
		);
	}
	if (groupBy === "status") {
		return firstMatch(
			[
				[{ $eq: ["$status", TICKET_STATUS.closed] }, "closed"],
				[{ $eq: ["$status", TICKET_STATUS.supportReply] }, "waiting"],
			],
			"needs-reply"
		);
	}
	return mapKeyExpression;
}

/** `activityAt` for the rows of a page (after $limit when no sort needs it first). */
export const ACTIVITY_STAGE = {
	$addFields: { activityAt: COMPUTED.activityAt },
} as const;

/**
 * Aggregation stages that order the matching tickets: by section (in
 * `sectionOrder`, the facet order; unlisted keys last) when grouping, then by
 * `sort`. Grouping adds `section`. Sorts on stored fields come first so the
 * `{ category, status, number }` index serves them.
 */
export function orderStages(
	sort: TicketSort,
	groupBy: TicketGroupBy,
	sectionOrder: readonly string[]
): mongoose.PipelineStage[] {
	const grouped = groupBy !== "none";
	const stages: mongoose.PipelineStage[] = [];
	const sortSpec: Record<string, 1 | -1> = {};
	if (grouped || sort === "activity" || sort === "waiting") {
		stages.push({ $addFields: { ...COMPUTED } });
	}
	if (grouped) {
		stages.push(
			{ $addFields: { section: sectionExpression(groupBy) } },
			{
				$addFields: {
					sectionRank: {
						$let: {
							in: {
								$cond: [{ $lt: ["$$i", 0] }, sectionOrder.length, "$$i"],
							},
							vars: { i: { $indexOfArray: [[...sectionOrder], "$section"] } },
						},
					},
				},
			}
		);
		sortSpec.sectionRank = 1;
	}
	for (const [key, dir] of SORTS[sort]) {
		sortSpec[key] = dir;
	}
	stages.push({ $sort: sortSpec });
	return stages;
}
