import { pickOption } from "@hype/contracts/list-options";
import type {
	AdminTicketList as AdminTicketListData,
	TicketGroupId,
	TicketSort,
} from "@hype/contracts/support-queues";
import {
	TICKET_GROUP_IDS,
	TICKET_GROUP_SECTIONS,
	TICKET_QUEUE_LABELS,
	TICKET_SORT_LABELS,
	TICKET_SORTS,
} from "@hype/contracts/support-queues";
import type { Route } from "next";
import { redirect } from "next/navigation";
import { OnePlayerParam } from "@/components/admin/kit/one-player-filter";
import { FilterChipLink } from "@/components/site/filter-chip";
import {
	ClearListFilters,
	ListFilter,
	ListSort,
	ListToolbar,
} from "@/components/site/list-controls";
import { ListFilters } from "@/components/site/list-filters";
import { ListSearch } from "@/components/site/list-search";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { MAP_ADMIN_PAGES, TICKET_QUEUE_PAGES } from "@/config/admin-tab-pages";
import { listHref } from "@/lib/search-query";

import { categoryChoices, openIn } from "./admin-queues";
import { AdminTicketList } from "./admin-ticket-list";
import { pageParam } from "./page-links";
import { load } from "./server-api";
import { StaffDenied } from "./staff-denied";

const TABS = ["open", "closed", "all"] as const;
const TAB_LABEL = { all: "All", closed: "Closed", open: "Open" } as const;
const PAGE_SIZE = 25;
const SORT_OPTIONS = TICKET_SORTS.map((value) => ({
	label: TICKET_SORT_LABELS[value],
	value,
}));
/** The server's own default for these tabs (only "needs reply" waits longest). */
const DEFAULT_SORT: TicketSort = "newest";

/** Map requests, reports and bugs have sections of their own (#1629). */
const QUEUE = "support";

/** The longest category the server takes (`category` of the staff list). */
const CATEGORY_MAX = 100;

/** The `user` param: the tickets of one player (#1702). */
const OBJECT_ID = /^[a-f0-9]{24}$/;

/** Old searches for sponsorships: they have their own section now (#1363). */
const SPONSORSHIP_SEARCHES = new Set([
	"sponsorship",
	"sponsorship request",
	"sponsorships",
]);

/** What the plain search form (no JavaScript) keeps besides the search. */
function keptParams(params: Record<string, string | undefined>) {
	const kept: Record<string, string> = {};
	for (const [key, value] of Object.entries(params)) {
		if (value) {
			kept[key] = value;
		}
	}
	return kept;
}

/** Old links to a group with its own section (bug reports, #1363) go there. */
function sectionHref(
	path: string,
	{
		q,
		sort,
		status,
		user,
	}: { q?: string; sort: TicketSort; status: string; user?: string }
) {
	const query = new URLSearchParams();
	const maps = path === MAP_ADMIN_PAGES.requests.path;
	if (status !== "open") {
		// A decided map request is accepted, rejected or done, never "closed".
		query.set("status", maps ? "all" : status);
	}
	if (q) {
		query.set("q", q);
	}
	if (sort === "oldest") {
		query.set("sort", sort);
	}
	if (user && !maps) {
		query.set("reporter", user);
	}
	const search = query.toString();
	return (search ? `${path}?${search}` : path) as Route;
}

function emptyText(label: string, status: string, filtered: boolean) {
	if (filtered) {
		return `No ${label} ticket matches these filters.`;
	}
	return `There are no ${status === "all" ? "" : `${status} `}tickets in the ${label} queue.`;
}

/** The category in the address, or undefined for every category. */
const categoryParam = (raw: string | undefined) =>
	raw?.trim().slice(0, CATEGORY_MAX) || undefined;

/** The staff ticket list. */
export async function AdminTicketsRoute({
	searchParams,
}: {
	searchParams: Promise<{
		category?: string;
		group?: string;
		page?: string;
		q?: string;
		sort?: string;
		status?: string;
		user?: string;
	}>;
}) {
	const sp = await searchParams;
	const { path } = TICKET_QUEUE_PAGES[QUEUE];
	const status = TABS.find((t) => t === sp.status) ?? "open";
	const page = pageParam(sp.page);
	const q = sp.q?.trim() || undefined;
	if (q && SPONSORSHIP_SEARCHES.has(q.toLowerCase())) {
		redirect("/admin/sponsorships");
	}
	// Staff applications have their own section too (#1363).
	if (sp.group === "applications") {
		redirect("/admin/applications");
	}
	const sort = pickOption(sp.sort, SORT_OPTIONS, DEFAULT_SORT);
	const group: TicketGroupId | undefined = TICKET_GROUP_IDS.find(
		(g) => g === sp.group
	);
	const category = categoryParam(sp.category);
	const user = sp.user && OBJECT_ID.test(sp.user) ? sp.user : undefined;
	const section = group ? TICKET_GROUP_SECTIONS[group] : undefined;
	if (section) {
		redirect(sectionHref(section, { q, sort, status, user }));
	}
	const sortQuery = sort === DEFAULT_SORT ? undefined : sort;
	// Before the read: what comes in during it counts as not seen.
	const listedAt = new Date().toISOString();
	const res = await load<AdminTicketListData>("/api/support/admin/tickets", {
		category,
		group,
		limit: PAGE_SIZE,
		page,
		q,
		queue: QUEUE,
		sort,
		status,
		user,
	});
	const label = TICKET_QUEUE_LABELS[QUEUE];
	const view = { category, group, q, sort: sortQuery, status, user };
	const hidden = keptParams({
		category,
		group,
		sort: sortQuery,
		status,
		user,
	});
	const groupOptions = res.ok
		? res.data.facets.groups
				.filter((f) => f.key !== "applications")
				.map((f) => ({
					label: `${f.label} (${f.count.toLocaleString("en-US")})`,
					value: f.key as TicketGroupId,
				}))
		: [];
	return (
		<PageContainer>
			<PageHeader
				description={
					res.ok
						? `${openIn(res.data.queues, QUEUE).toLocaleString("en-US")} open in ${label}`
						: undefined
				}
				title="Support tickets"
			/>
			{res.ok ? (
				<div className="space-y-3">
					<nav aria-label="Status" className="flex flex-wrap gap-1.5">
						{TABS.map((t) => (
							<FilterChipLink
								active={t === status}
								href={listHref(path, { ...view, status: t })}
								key={t}
							>
								{TAB_LABEL[t]}
							</FilterChipLink>
						))}
					</nav>
					{user ? <OnePlayerParam id={user} param="user" /> : null}
					<ListToolbar
						search={
							<ListSearch
								hidden={hidden}
								label="Search tickets"
								placeholder="Search # / subject / category"
							/>
						}
					>
						<ListFilters
							params={["group", "category"]}
							showLabel="Show tickets"
						>
							<ListFilter
								allLabel="All groups"
								label="Group"
								options={groupOptions}
								param="group"
								value={group ?? ""}
							/>
							<ListFilter
								allLabel="All categories"
								label="Category"
								options={categoryChoices(res.data.facets.categories, category)}
								param="category"
								value={category ?? ""}
							/>
						</ListFilters>
						<ListSort
							defaultValue={DEFAULT_SORT}
							options={SORT_OPTIONS}
							value={sort}
						/>
						<ClearListFilters params={["category", "group", "user"]} />
					</ListToolbar>
					{res.data.items.length === 0 ? (
						<p className="rounded-lg bg-tint p-6 text-center text-muted-foreground text-sm">
							{emptyText(
								label,
								status,
								Boolean(q || category || group || user)
							)}
						</p>
					) : (
						<AdminTicketList
							category={category}
							first={{
								items: res.data.items,
								limit: res.data.limit,
								page: res.data.page,
								pages: res.data.pages,
								total: res.data.total,
							}}
							group={group}
							hrefQuery={view}
							limit={PAGE_SIZE}
							listedAt={listedAt}
							path={path}
							q={q}
							queue={QUEUE}
							sort={sort}
							status={status}
							user={user}
						/>
					)}
				</div>
			) : (
				<StaffDenied status={res.status} />
			)}
		</PageContainer>
	);
}
