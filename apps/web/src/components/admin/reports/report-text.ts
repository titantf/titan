// Words and filter values of the staff Reports section (#1629). Statuses and
// sorting are the ones of the bug reports (../bug-reports/bug-report-text.ts).
import {
	REPORT_CATEGORIES,
	REPORTS_PATH,
	type ReportCategory,
	type ReportRow,
} from "@hype/contracts/admin-reports";
import {
	BUG_REPORT_SORTS,
	BUG_REPORT_STATUSES,
	type BugReportSort,
	type BugReportStatus,
} from "@hype/contracts/bug-reports";
import {
	type ContentReportType,
	ticketCategoryLabel,
} from "@hype/contracts/support";
import type { Route } from "next";

export const REPORTS_KEY = ["admin", "reports"] as const;

export const reportHref = (number: number) =>
	`${REPORTS_PATH}/${number}` as Route;

/** The list's filters as the address keeps them ("" = the default). */
export const REPORT_FILTER_DEFAULTS = {
	category: "",
	q: "",
	reporter: "",
	sort: "newest",
	status: "open",
};
export type ReportFilterKey = keyof typeof REPORT_FILTER_DEFAULTS;

const USER_ID = /^[a-f0-9]{24}$/i;

const pick = <T extends string>(
	value: string,
	values: readonly T[]
): T | undefined => values.find((v) => v === value);

/** The address's filters, checked: unknown values fall back to the default. */
export function readReportFilters(f: Record<ReportFilterKey, string>) {
	return {
		category: pick<ReportCategory>(f.category, REPORT_CATEGORIES),
		q: f.q.trim() || undefined,
		reporter: USER_ID.test(f.reporter) ? f.reporter : undefined,
		sort: pick<BugReportSort>(f.sort, BUG_REPORT_SORTS) ?? "newest",
		status: pick<BugReportStatus>(f.status, BUG_REPORT_STATUSES) ?? "open",
	};
}
export type ReportFilters = ReturnType<typeof readReportFilters>;

/** Filters that are on, for "Filters (2)" (the search box is apart). */
export const activeFilters = (f: ReportFilters): number =>
	[f.category, f.reporter, f.status !== "open"].filter(Boolean).length;

/**
 * An empty list's words and the way on. It starts on open reports, so an empty
 * one never says that there are no reports, and a search that found nothing
 * goes on in the closed ones.
 */
export function emptyReports(f: ReportFilters): {
	action?: { label: string; patch: Partial<Record<ReportFilterKey, string>> };
	hint: string;
	title: string;
} {
	const all = f.status === "all";
	const usual = !f.q && activeFilters(f) === 0;
	if (all && !(f.q || f.category || f.reporter)) {
		return {
			hint: "Reports from the website, the in-game !report menu and staff show up here.",
			title: "No reports yet",
		};
	}
	if (f.q && !all) {
		return {
			action: { label: "Search every status", patch: { status: "all" } },
			hint: "It may be closed or have another status.",
			title: "No report matches",
		};
	}
	return {
		action: {
			label: "Show all reports",
			patch: { category: "", q: "", reporter: "", status: "all" },
		},
		hint: usual
			? "New reports show up here."
			: "Try another word, number, status or category.",
		title: usual ? "No open reports" : "No report matches",
	};
}

export const CATEGORY_OPTIONS = [
	{ label: "Any category", value: "" },
	...REPORT_CATEGORIES.map((value) => ({
		label: ticketCategoryLabel(value),
		value,
	})),
];

const ABOUT_WORDS: Record<ContentReportType, string> = {
	comment: "A comment",
	contract: "A contract",
	forum_comment: "A forum reply",
	forum_thread: "A forum thread",
	gallery_picture: "A gallery picture",
	group_message: "A guild or group message",
	post: "A post",
	private_message: "A private message",
	profile_comment: "A profile comment",
	profile_look: "A profile design",
	profile_theme: "A profile theme",
	trade_offer: "A trade",
	trade_post: "A trade post",
	trade_rating: "A trade rating",
};

/** About a private message: the staff log says who read it. */
export const isMessageReport = (about: ReportRow["about"]): boolean =>
	about?.type === "private_message" || about?.type === "group_message";

/** The reason a ban from a player report starts with, by its category. */
const BAN_REASONS: Partial<Record<string, string>> = {
	"Abuse of Power": "Abuse of power",
	"Abusive Chat": "Abusive chat",
	Cheating: "Cheating",
	Griefing: "Griefing",
	Harrassment: "Harassment",
	Spam: "Spam",
};

/**
 * The reason the ban window opens with from a report (#2066). The banned
 * player reads it, so it never says who reported them.
 */
export function banReasonOf({
	about,
	category,
}: Pick<ReportRow, "about" | "category">): string {
	const words = about && about.type !== "player" ? aboutWords(about) : null;
	return words
		? `Broke the rules with ${words.charAt(0).toLowerCase()}${words.slice(1)}`
		: (BAN_REASONS[category] ?? "Broke the rules");
}

/** What was reported, in a few words: a player by name, or the kind. */
export function aboutWords(about: ReportRow["about"]): string | null {
	if (!about) {
		return null;
	}
	const { id, type } = about;
	if (type === "player") {
		return id;
	}
	return type in ABOUT_WORDS
		? ABOUT_WORDS[type as ContentReportType]
		: type.replaceAll("_", " ");
}
