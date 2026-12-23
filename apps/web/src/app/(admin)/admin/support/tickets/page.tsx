import { pickOption } from "@hype/contracts/list-options";
import type {
	AdminTicketList as AdminTicketListData,
	TicketGroupId,
	TicketQueue,
	TicketSort,
} from "@hype/contracts/support-queues";
import {
	TICKET_GROUP_IDS,
	TICKET_GROUP_SECTIONS,
	TICKET_QUEUE_LABELS,
	TICKET_QUEUES,
	TICKET_SORT_LABELS,
	TICKET_SORTS,
} from "@hype/contracts/support-queues";
import { cn } from "@hype/ui/lib/utils";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
	ClearListFilters,
	ListFilter,
	ListSort,
	ListToolbar,
} from "@/components/site/list-controls";
import { ListSearch } from "@/components/site/list-search";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { openIn, queueParam } from "@/components/support/admin-queues";
import { AdminTicketList } from "@/components/support/admin-ticket-list";
import { pageParam } from "@/components/support/page-links";
import { load } from "@/components/support/server-api";
import { StaffDenied } from "@/components/support/staff-denied";

export const metadata: Metadata = { title: "Support Tickets" };

const TABS = ["open", "closed", "all"] as const;
const PAGE_SIZE = 25;
const PATH = "/admin/support/tickets";
const SORT_OPTIONS = TICKET_SORTS.map((value) => ({
	label: TICKET_SORT_LABELS[value],
	value,
}));
/** The server's own default for these tabs (only "needs reply" waits longest). */
const DEFAULT_SORT: TicketSort = "newest";

/** Old searches for sponsorships: they have their own section now (#1363). */
const SPONSORSHIP_SEARCHES = new Set([
	"sponsorship",
	"sponsorship request",
	"sponsorships",
]);

const SEGMENTS = "flex gap-1 rounded-lg bg-muted p-[3px]";
const segment = (active: boolean) =>
	cn(
		"inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-sm capitalize",
		active ? "bg-background shadow-sm" : "text-muted-foreground"
	);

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
	{ q, sort, status }: { q?: string; sort: TicketSort; status: string }
) {
	const query = new URLSearchParams();
	if (status !== "open") {
		query.set("status", status);
	}
	if (q) {
		query.set("q", q);
	}
	if (sort === "oldest") {
		query.set("sort", sort);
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

export default async function AdminTicketsPage({
	searchParams,
}: {
	searchParams: Promise<{
		group?: string;
		page?: string;
		q?: string;
		queue?: string;
		sort?: string;
		status?: string;
	}>;
}) {
	const sp = await searchParams;
	const queue: TicketQueue = queueParam(sp.queue);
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
	const section = group ? TICKET_GROUP_SECTIONS[group] : undefined;
	if (section) {
		redirect(sectionHref(section, { q, sort, status }));
	}
	const sortQuery = sort === DEFAULT_SORT ? undefined : sort;
	const res = await load<AdminTicketListData>("/api/support/admin/tickets", {
		group,
		limit: PAGE_SIZE,
		page,
		q,
		queue,
		sort,
		status,
	});
	const label = TICKET_QUEUE_LABELS[queue];
	// Support is the default queue, so its links stay as they were.
	const queueQuery = queue === "support" ? undefined : queue;
	// Groups belong to one queue, so a queue switch drops the group.
	const view = { group, q, queue: queueQuery, sort: sortQuery, status };
	const hidden = keptParams({
		group,
		queue: queueQuery,
		sort: sortQuery,
		status,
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
						? `${openIn(res.data.queues, queue).toLocaleString("en-US")} open in ${label}`
						: undefined
				}
				title="Support Tickets"
			/>
			{res.ok ? (
				<div className="space-y-3">
					<div className="flex flex-wrap gap-2">
						<nav aria-label="Queue" className={SEGMENTS}>
							{TICKET_QUEUES.map((key) => (
								<Link
									aria-current={key === queue ? "page" : undefined}
									className={segment(key === queue)}
									href={{
										pathname: PATH,
										query: {
											q,
											queue: key === "support" ? undefined : key,
											sort: sortQuery,
											status,
										},
									}}
									key={key}
								>
									{TICKET_QUEUE_LABELS[key]}
									<span className="text-muted-foreground text-xs tabular-nums">
										{openIn(res.data.queues, key).toLocaleString("en-US")}
									</span>
								</Link>
							))}
						</nav>
						<nav aria-label="Status" className={SEGMENTS}>
							{TABS.map((t) => (
								<Link
									aria-current={t === status ? "page" : undefined}
									className={segment(t === status)}
									href={{ pathname: PATH, query: { ...view, status: t } }}
									key={t}
								>
									{t}
								</Link>
							))}
						</nav>
					</div>
					<ListToolbar
						search={
							<ListSearch
								hidden={hidden}
								label="Search tickets"
								placeholder="Search # / subject / category"
							/>
						}
					>
						<ListFilter
							allLabel="All groups"
							label="Group"
							options={groupOptions}
							param="group"
							value={group ?? ""}
						/>
						<ListSort
							defaultValue={DEFAULT_SORT}
							options={SORT_OPTIONS}
							value={sort}
						/>
						<ClearListFilters params={["group"]} />
					</ListToolbar>
					{res.data.items.length === 0 ? (
						<p className="rounded-lg bg-tint p-6 text-center text-muted-foreground text-sm">
							{emptyText(label, status, Boolean(q || group))}
						</p>
					) : (
						<AdminTicketList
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
							q={q}
							queue={queue}
							sort={sort}
							status={status}
						/>
					)}
				</div>
			) : (
				<StaffDenied status={res.status} />
			)}
		</PageContainer>
	);
}
