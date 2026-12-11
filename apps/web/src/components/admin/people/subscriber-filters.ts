/** Filters and orders of the subscribers list, as the address bar keeps them. */
import type {
	SubscriberSort,
	SubscriberSource,
	SubscriberStatus,
} from "@hype/contracts/staff-people";
import {
	SUBSCRIBER_ENDED_DAYS,
	SUBSCRIBER_SORTS,
	SUBSCRIBER_SOURCES,
	SUBSCRIBER_STATUSES,
} from "@hype/contracts/staff-people";

/** Address-bar filters; a value equal to its default is left out of the URL. */
export const SUBSCRIBER_DEFAULTS = {
	page: "1",
	q: "",
	renews: "",
	sort: "ending",
	source: "",
	status: "active",
};

export const STATUS_LABEL: Record<SubscriberStatus, string> = {
	active: "Active",
	ended: "Ended",
	ending: "Ending soon",
	lifetime: "Lifetime",
};

export const SOURCE_LABEL: Record<SubscriberSource, string> = {
	coupon: "Coupon",
	granted: "Granted by staff",
	keys: "Paid with keys",
	paid: "Paid",
	trial: "Free trial",
	unknown: "Unknown",
};

/** Why the list is empty, per status. */
export const EMPTY_STATE: Record<
	SubscriberStatus,
	{ hint: string; title: string }
> = {
	active: {
		hint: "Nobody has Titan Plus right now. Staff who only have it with their role are not listed.",
		title: "No active subscribers",
	},
	ended: {
		hint: `Nobody's Titan Plus ended in the last ${SUBSCRIBER_ENDED_DAYS} days.`,
		title: "Nothing ended lately",
	},
	ending: {
		hint: "Nobody's Titan Plus ends this week.",
		title: "Nothing ends soon",
	},
	lifetime: {
		hint: "Nobody has lifetime Titan Plus.",
		title: "No lifetime subscribers",
	},
};

export type SourceFilter = SubscriberSource | "any";

export const SOURCE_OPTIONS: { label: string; value: SourceFilter }[] = [
	{ label: "All sources", value: "any" },
	...SUBSCRIBER_SOURCES.map((value) => ({
		label: SOURCE_LABEL[value],
		value,
	})),
];

export type RenewsFilter = "any" | "1" | "0";

export const RENEWS_OPTIONS: { label: string; value: RenewsFilter }[] = [
	{ label: "Renews or not", value: "any" },
	{ label: "Renews", value: "1" },
	{ label: "Does not renew", value: "0" },
];

/** The default order reads "Ending soonest", or "Recently ended" in the ended list. */
export function sortOptions(
	status: SubscriberStatus
): { label: string; value: SubscriberSort }[] {
	return [
		{
			label: status === "ended" ? "Recently ended" : "Ending soonest",
			value: "ending",
		},
		{ label: "Newest subscriber", value: "newest" },
		{ label: "Longest subscriber", value: "longest" },
		{ label: "Name A to Z", value: "name" },
	];
}

export const statusOf = (value: string): SubscriberStatus =>
	SUBSCRIBER_STATUSES.find((s) => s === value) ?? "active";

export const sourceOf = (value: string): SourceFilter =>
	SUBSCRIBER_SOURCES.find((s) => s === value) ?? "any";

export const renewsOf = (value: string): RenewsFilter =>
	value === "1" || value === "0" ? value : "any";

export const sortOf = (value: string): SubscriberSort =>
	SUBSCRIBER_SORTS.find((s) => s === value) ?? "ending";
