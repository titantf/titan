/**
 * The categories, areas, states and limits of bug reports, and their words,
 * without zod for client bundles (`@hype/contracts/bug-reports` re-exports them
 * next to its schemas).
 */

/** The admin section that holds bug reports. */
export const BUG_REPORTS_PATH = "/admin/bug-reports";

/**
 * Categories of the bug, map bug and exploit groups (the server's category
 * registry; a test keeps the two equal).
 */
export const BUG_REPORT_CATEGORIES = [
	"Bug Report",
	"General Bug",
	"Website Bug",
	"Forum Bug",
	"Mann vs Machine Bug",
	"Server Bug",
	"Gamemode Bug",
	"Item/Loot Bug",
	"Quest Bug",
	"Item Bug",
	"Map Bug",
	"Map Exploit",
	"Gamebreaking Exploit",
	"Website Exploit",
	"Forum Exploit",
] as const;
export type BugReportCategory = (typeof BUG_REPORT_CATEGORIES)[number];

/** How bad a bug is, set by staff; absent until someone triages it. */
export const BUG_SEVERITIES = ["low", "medium", "high", "critical"] as const;
export type BugSeverity = (typeof BUG_SEVERITIES)[number];
export const BUG_SEVERITY_LABELS: Record<BugSeverity, string> = {
	critical: "Critical",
	high: "High",
	low: "Low",
	medium: "Medium",
};

/** Part of Titan a bug is in, set by staff; absent until someone triages it. */
export const BUG_AREAS = [
	"website",
	"forum",
	"discord",
	"servers",
	"gamemodes",
	"mvm",
	"items",
	"quests",
	"maps",
	"exploits",
	"map-exploits",
	"other",
] as const;
export type BugArea = (typeof BUG_AREAS)[number];
export const BUG_AREA_LABELS: Record<BugArea, string> = {
	discord: "Discord",
	exploits: "Exploits",
	forum: "Forum",
	gamemodes: "Gamemodes",
	items: "Items and loot",
	"map-exploits": "Map exploits",
	maps: "Maps",
	mvm: "Mann vs Machine",
	other: "Other",
	quests: "Contracts",
	servers: "Game servers",
	website: "Website",
};

/**
 * Status filter of the list. Open = anything not closed (the default);
 * Needs reply = Open + User Reply; Waiting on player = Support Reply.
 */
export const BUG_REPORT_STATUSES = [
	"open",
	"needs-reply",
	"waiting",
	"closed",
	"all",
] as const;
export type BugReportStatus = (typeof BUG_REPORT_STATUSES)[number];
export const BUG_REPORT_STATUS_LABELS: Record<BugReportStatus, string> = {
	all: "All",
	closed: "Closed",
	"needs-reply": "Needs reply",
	open: "Open",
	waiting: "Waiting on player",
};

/** What the edit dialog may set the status to. */
export const BUG_REPORT_SET_STATUSES = ["open", "waiting", "closed"] as const;
export type BugReportSetStatus = (typeof BUG_REPORT_SET_STATUSES)[number];

/** Linked GitHub issue filter: with one, or without. */
export const BUG_REPORT_ISSUE_FILTERS = ["linked", "none"] as const;
export type BugReportIssueFilter = (typeof BUG_REPORT_ISSUE_FILTERS)[number];
export const BUG_REPORT_ISSUE_FILTER_LABELS: Record<
	BugReportIssueFilter,
	string
> = {
	linked: "Has an issue",
	none: "No issue",
};

/** "Unset" in the severity and area filters. */
export const BUG_UNSET = "unset";

export const BUG_REPORT_SORTS = ["newest", "oldest"] as const;
export type BugReportSort = (typeof BUG_REPORT_SORTS)[number];

export const BUG_REPORT_LIMITS = {
	/** GitHub issue box: a number, #number or an issue link. */
	issue: 200,
	message: 8000,
	/** Rows a page of the list holds. */
	page: 25,
	subject: 150,
} as const;

/** The code repository bug reports become issues of. */
export const BUG_ISSUES_REPO = "titantf/titan";
export const bugIssueUrl = (issue: number) =>
	`https://github.com/${BUG_ISSUES_REPO}/issues/${issue}`;

const ISSUE_NUMBER = /^#?(\d{1,7})$/;
const ISSUE_URL =
	/^(?:https?:\/\/)?(?:www\.)?github\.com\/titantf\/titan\/issues\/(\d{1,7})(?:[/?#].*)?$/i;

/**
 * Issue number of what staff typed: `123`, `#123` or a titantf/titan issue
 * link. Null for anything else (another repo, a pull request, words).
 */
export function parseBugIssue(text: string): number | null {
	const value = text.trim();
	const match = ISSUE_NUMBER.exec(value) ?? ISSUE_URL.exec(value);
	const issue = match ? Number(match[1]) : 0;
	return issue > 0 ? issue : null;
}
