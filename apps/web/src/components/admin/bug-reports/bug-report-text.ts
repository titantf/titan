// Words, tones and filter values of the staff Bug reports section (#1363).
import {
	BUG_AREA_LABELS,
	BUG_AREAS,
	BUG_REPORT_ISSUE_FILTER_LABELS,
	BUG_REPORT_ISSUE_FILTERS,
	BUG_REPORT_SORTS,
	BUG_REPORT_STATUS_LABELS,
	BUG_REPORT_STATUSES,
	BUG_REPORTS_PATH,
	BUG_SEVERITIES,
	BUG_SEVERITY_LABELS,
	BUG_UNSET,
	type BugArea,
	type BugReportIssueFilter,
	type BugReportSort,
	type BugReportStatus,
	type BugSeverity,
} from "@hype/contracts/bug-report-text";
import type { Route } from "next";

import type { Tone } from "@/components/admin/kit/status-pill";

export const BUG_REPORTS_KEY = ["admin", "bug-reports"] as const;

export const bugReportHref = (number: number) =>
	`${BUG_REPORTS_PATH}/${number}` as Route;

/** The list's filters as the address keeps them ("" = the default). */
export const BUG_FILTER_DEFAULTS = {
	area: "",
	issue: "",
	q: "",
	reporter: "",
	severity: "",
	sort: "newest",
	status: "open",
};
export type BugFilterKey = keyof typeof BUG_FILTER_DEFAULTS;

const USER_ID = /^[a-f0-9]{24}$/i;

const pick = <T extends string>(
	value: string,
	values: readonly T[]
): T | undefined => values.find((v) => v === value);

type SeverityFilter = BugSeverity | typeof BUG_UNSET;
type AreaFilter = BugArea | typeof BUG_UNSET;

/** The address's filters, checked: unknown values fall back to the default. */
export function readBugFilters(f: Record<BugFilterKey, string>) {
	return {
		area: pick<AreaFilter>(f.area, [...BUG_AREAS, BUG_UNSET]),
		issue: pick<BugReportIssueFilter>(f.issue, BUG_REPORT_ISSUE_FILTERS),
		q: f.q.trim() || undefined,
		reporter: USER_ID.test(f.reporter) ? f.reporter : undefined,
		severity: pick<SeverityFilter>(f.severity, [...BUG_SEVERITIES, BUG_UNSET]),
		sort: pick<BugReportSort>(f.sort, BUG_REPORT_SORTS) ?? "newest",
		status: pick<BugReportStatus>(f.status, BUG_REPORT_STATUSES) ?? "open",
	};
}
export type BugFilters = ReturnType<typeof readBugFilters>;

/** Filters that are on, for "Filters (2)" (the search box is apart). */
export const activeFilters = (f: BugFilters): number => {
	const on = [f.area, f.issue, f.reporter, f.severity, f.status !== "open"];
	return on.filter(Boolean).length;
};

/**
 * An empty list's words and the way on, as the reports' list has them: it
 * starts on open ones, so a search that found nothing goes on in the rest.
 */
export function emptyBugReports(f: BugFilters): {
	action?: { label: string; patch: Partial<Record<BugFilterKey, string>> };
	hint: string;
	title: string;
} {
	const usual = !f.q && activeFilters(f) === 0;
	if (f.status !== "all" && f.q) {
		return {
			action: { label: "Search every status", patch: { status: "all" } },
			hint: "It may be closed or have another status.",
			title: "No bug report matches",
		};
	}
	if (f.status === "all" && !f.q && activeFilters(f) === 1) {
		return {
			hint: "Bugs from the Bug Report form, the in-game !report menu and staff show up here.",
			title: "No bug reports yet",
		};
	}
	return {
		action: {
			label: "Show all bug reports",
			patch: {
				area: "",
				issue: "",
				q: "",
				reporter: "",
				severity: "",
				status: "all",
			},
		},
		hint: usual
			? "New bug reports show up here."
			: "Try another word, number, status or area.",
		title: usual ? "No open bug reports" : "No bug report matches",
	};
}

export const STATUS_CHIPS = BUG_REPORT_STATUSES.map((value) => ({
	label: BUG_REPORT_STATUS_LABELS[value],
	value,
}));

const ANY = { label: "Any", value: "" };
const UNSET_OPTION = { label: "Not set", value: BUG_UNSET };

export const SEVERITY_OPTIONS = [
	{ ...ANY, label: "Any severity" },
	...[...BUG_SEVERITIES]
		.reverse()
		.map((value) => ({ label: BUG_SEVERITY_LABELS[value], value })),
	UNSET_OPTION,
];

export const AREA_OPTIONS = [
	{ ...ANY, label: "Any area" },
	...BUG_AREAS.map((value) => ({ label: BUG_AREA_LABELS[value], value })),
	UNSET_OPTION,
];

export const ISSUE_OPTIONS = [
	{ ...ANY, label: "Any GitHub issue" },
	...BUG_REPORT_ISSUE_FILTERS.map((value) => ({
		label: BUG_REPORT_ISSUE_FILTER_LABELS[value],
		value,
	})),
];

export const SORT_OPTIONS = [
	{ label: "Newest first", value: "newest" },
	{ label: "Oldest first", value: "oldest" },
] as const satisfies readonly { label: string; value: BugReportSort }[];

export const SEVERITY_TONE: Record<BugSeverity, Tone> = {
	critical: "bad",
	high: "bad",
	low: "neutral",
	medium: "wait",
};

/** Legacy ticket status (0 Closed, 1 Open, 2 Support Reply, 3 User Reply). */
export function statusTone(status: number): Tone {
	if (status === 0) {
		return "neutral";
	}
	return status === 2 ? "wait" : "accent";
}

/** What the status means for staff, in the list. */
export function statusWords(status: number): string {
	if (status === 0) {
		return "Closed";
	}
	return status === 2 ? "Waiting on player" : "Needs reply";
}
