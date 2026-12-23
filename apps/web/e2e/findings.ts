// Groups the crawl's findings by cause, so one broken part of the site frame
// reads as one line with its pages instead of hundreds of failed pages. Pure
// (unit-tested in findings.test.ts); scripts/e2e.ts prints the result.

/** The fields of a crawl record (crawl.spec.ts) that hold findings. */
export interface CrawlVisit {
	axe?: { id: string; targets: string[] }[];
	axeError?: string | null;
	clsShifts?: { sources?: string[] }[];
	consoleErrors?: { expected?: boolean; text: string }[];
	hydration?: { text: string }[];
	outcome?: string;
	overflow?: { offenders: { selector: string }[] } | null;
	pattern: string;
	requests?: {
		expected?: boolean;
		failure?: string;
		method: string;
		status: number;
		url: string;
	}[];
	role: string;
	serverRender?: { text: string }[];
	softNotFound?: boolean;
	status?: number;
	statusOk?: boolean;
	theme: string;
	viewport: string;
}

export interface FindingGroup {
	cause: string;
	/** The crawl projects it was seen in, such as `admin-light-1440`. */
	projects: string[];
	/** The routes it was seen on. */
	routes: string[];
	visits: number;
}

const MAX_CAUSE_LENGTH = 220;
const MAX_ROUTES_SHOWN = 6;
const ID_RE = /\b(?:[0-9a-f]{24}|[0-9a-f]{8}-[0-9a-f-]{27}|\d{4,})\b/gi;
const SPACE_RE = /\s+/g;
/** Mirrors a failed request, which is listed on its own with its address. */
const RESOURCE_ERROR = "Failed to load resource";

/** One line without the ids that differ from page to page. */
const plain = (text: string): string =>
	text
		.replace(ID_RE, "N")
		.replace(SPACE_RE, " ")
		.trim()
		.slice(0, MAX_CAUSE_LENGTH);

/** The address of a request without its query. */
const addressOf = (url: string): string => url.split("?")[0] ?? url;

function pageCauses(visit: CrawlVisit): string[] {
	const causes: string[] = [];
	if (visit.statusOk === false) {
		causes.push(`page: ${visit.status} ${visit.outcome}`);
	}
	if (visit.softNotFound) {
		causes.push(`page: not-found screen served with ${visit.status}`);
	}
	if (visit.overflow) {
		causes.push(
			`overflow: ${visit.overflow.offenders[0]?.selector ?? "unknown element"}`
		);
	}
	if (visit.clsShifts?.length) {
		const moved = visit.clsShifts.flatMap((shift) => shift.sources ?? []);
		causes.push(`layout shift: ${moved[0] || "unknown element"}`);
	}
	if (visit.axeError) {
		causes.push(`axe did not run: ${visit.axeError}`);
	}
	return causes;
}

/** Every distinct cause one visit failed for. */
export function causesOf(visit: CrawlVisit): string[] {
	const causes = [
		...pageCauses(visit),
		...(visit.axe ?? []).flatMap(({ id, targets }) =>
			(targets.length > 0 ? targets : ["unknown element"]).map(
				(target) => `axe ${id}: ${target}`
			)
		),
		...(visit.requests ?? [])
			.filter((request) => !request.expected)
			.map(
				({ failure, method, status, url }) =>
					`request: ${status || failure} ${method} ${addressOf(url)}`
			),
		...(visit.consoleErrors ?? [])
			.filter(
				(entry) => !(entry.expected || entry.text.startsWith(RESOURCE_ERROR))
			)
			.map((entry) => `console: ${entry.text}`),
		...(visit.hydration ?? []).map((entry) => `hydration: ${entry.text}`),
		...(visit.serverRender ?? []).map(
			(entry) => `server render: ${entry.text}`
		),
	];
	return [...new Set(causes.map(plain))];
}

/** The findings of a crawl, the cause that hits the most visits first. */
export function groupFindings(visits: readonly CrawlVisit[]): FindingGroup[] {
	const groups = new Map<
		string,
		{ projects: Set<string>; routes: Set<string>; visits: number }
	>();
	for (const visit of visits) {
		for (const cause of causesOf(visit)) {
			const group = groups.get(cause) ?? {
				projects: new Set<string>(),
				routes: new Set<string>(),
				visits: 0,
			};
			group.projects.add(`${visit.role}-${visit.theme}-${visit.viewport}`);
			group.routes.add(visit.pattern);
			group.visits += 1;
			groups.set(cause, group);
		}
	}
	return [...groups]
		.map(([cause, group]) => ({
			cause,
			projects: [...group.projects].sort(),
			routes: [...group.routes].sort(),
			visits: group.visits,
		}))
		.sort((a, b) => b.visits - a.visits || a.cause.localeCompare(b.cause));
}

/** One line per cause: how many visits, what, and the first few routes. */
export function findingLines(groups: readonly FindingGroup[]): string[] {
	return groups.map(({ cause, projects, routes, visits }) => {
		const shown = routes.slice(0, MAX_ROUTES_SHOWN).join(" ");
		const more = routes.length - MAX_ROUTES_SHOWN;
		return `${visits}x ${cause} [${projects.join(", ")}] ${shown}${more > 0 ? ` +${more} more` : ""}`;
	});
}
