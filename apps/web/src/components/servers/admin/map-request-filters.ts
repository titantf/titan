// The filters of the map request queue as they are written in the address
// bar, and what each one sends to GET /api/servers/admin/map-requests.
import type {
	MapRequestSort,
	MapRequestStatus,
	MapRequestType,
} from "@hype/contracts/staff-maps-commands";

export type RequestStatusFilter = MapRequestStatus | "all";

export const STATUS_ORDER: RequestStatusFilter[] = [
	"open",
	"accepted",
	"rejected",
	"done",
	"all",
];

export const STATUS_LABEL: Record<MapRequestStatus, string> = {
	accepted: "Accepted",
	done: "Done",
	open: "Open",
	rejected: "Rejected",
};

/** `status` of the address bar; anything unknown is the open queue. */
export const statusOf = (value: string): RequestStatusFilter =>
	(STATUS_ORDER as string[]).includes(value)
		? (value as RequestStatusFilter)
		: "open";

/** Short names in the address bar for the three kinds of request. */
export type RequestTypeFilter = "all" | "addition" | "update" | "removal";

export const TYPE_OPTIONS: { label: string; value: RequestTypeFilter }[] = [
	{ label: "All types", value: "all" },
	{ label: "Addition", value: "addition" },
	{ label: "Update", value: "update" },
	{ label: "Removal", value: "removal" },
];

const TYPE_PARAM: Record<Exclude<RequestTypeFilter, "all">, MapRequestType> = {
	addition: "Map Addition",
	removal: "Map Removal",
	update: "Map Update",
};

/** `type` of the address bar; anything unknown is every type. */
export const typeOf = (value: string): RequestTypeFilter =>
	Object.hasOwn(TYPE_PARAM, value) ? (value as RequestTypeFilter) : "all";

/** The API's `type` for a filter value (none for "all"). */
export const typeParam = (
	value: RequestTypeFilter
): MapRequestType | undefined =>
	value === "all" ? undefined : TYPE_PARAM[value];

export const REQUEST_SORT_OPTIONS: { label: string; value: MapRequestSort }[] =
	[
		{ label: "Newest first", value: "newest" },
		{ label: "Oldest first", value: "oldest" },
	];

/** `sort` of the address bar; anything unknown is newest first. */
export const requestSortOf = (value: string): MapRequestSort =>
	value === "oldest" ? "oldest" : "newest";

/** Why the list is empty and what to do about it. */
export function emptyRequestsCopy(
	status: RequestStatusFilter,
	type: RequestTypeFilter,
	q: string
): { hint: string; title: string } {
	if (q) {
		return {
			hint: "Check the spelling, clear the search or look under another status.",
			title: `No requests match "${q}"`,
		};
	}
	const kind = type === "all" ? "" : `${type} `;
	if (status === "open") {
		return {
			hint:
				type === "all"
					? "Nothing is waiting. New requests from players show up here."
					: "Nothing of this type is waiting. Look under all types.",
			title: `No open ${kind}requests`,
		};
	}
	if (status === "all") {
		return {
			hint:
				type === "all"
					? "Players send requests from the Maps page of the site."
					: "Look under all types.",
			title: type === "all" ? "No map requests yet" : `No ${kind}requests`,
		};
	}
	return {
		hint: "Requests move here when staff decide them.",
		title: `No ${STATUS_LABEL[status].toLowerCase()} ${kind}requests`,
	};
}
