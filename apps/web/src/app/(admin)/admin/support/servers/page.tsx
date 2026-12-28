import { pickFilter, pickOption } from "@hype/contracts/list-options";
import type { PageResult } from "@hype/contracts/pagination";
import { searchWords } from "@hype/contracts/search-words";
import {
	SPONSORED_SERVER_SORTS,
	SPONSORED_SERVER_STATUS_OPTIONS,
} from "@hype/contracts/staff-list-options";
import type { Metadata } from "next";
import { requireAdminRole } from "@/components/admin/require-role";
import {
	ClearListFilters,
	ListFilter,
	ListSort,
	ListToolbar,
} from "@/components/site/list-controls";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import {
	AdminServerList,
	type AdminServerRow,
} from "@/components/support/admin-server-list";
import { pageParam } from "@/components/support/page-links";
import { load } from "@/components/support/server-api";
import { StaffDenied } from "@/components/support/staff-denied";

export const metadata: Metadata = { title: "Sponsored servers" };

const PATH = "/admin/support/servers";
const LIMIT = 50;

export default async function AdminServersPage({
	searchParams,
}: {
	searchParams: Promise<{
		page?: string;
		q?: string;
		sort?: string;
		status?: string;
	}>;
}) {
	await requireAdminRole("root", PATH);
	const sp = await searchParams;
	const page = pageParam(sp.page);
	const q = sp.q?.trim() ?? "";
	const words = searchWords(q);
	const sort = pickOption(sp.sort, SPONSORED_SERVER_SORTS, "newest");
	const status = pickFilter(sp.status, SPONSORED_SERVER_STATUS_OPTIONS);
	// Search, order and status, kept by the page links.
	const view = {
		q: q || undefined,
		sort: sort === "newest" ? undefined : sort,
		status,
	};
	const res = await load<PageResult<AdminServerRow>>(
		"/api/support/admin/startups/orders",
		{ ...view, limit: LIMIT, page }
	);
	const narrowed = words.length > 0 || status !== undefined;
	return (
		<PageContainer>
			<PageHeader
				description="Orders for a sponsored server. Only owners see this page."
				title="Sponsored servers"
			/>
			{res.ok && (narrowed || res.data.items.length > 0) ? (
				<div className="space-y-2 pb-3">
					<ListToolbar
						search={
							<ListSearch
								label="Search sponsored servers"
								placeholder="Number, sponsor or SteamID"
							/>
						}
					>
						<ListFilter
							allLabel="All statuses"
							label="Status"
							options={SPONSORED_SERVER_STATUS_OPTIONS}
							param="status"
							value={status ?? ""}
						/>
						<ListSort
							defaultValue="newest"
							options={SPONSORED_SERVER_SORTS}
							value={sort}
						/>
						<ClearListFilters params={["status"]} />
					</ListToolbar>
					<SearchSummary
						clearHref={PATH}
						count={res.data.total}
						noun={["server", "servers"]}
						query={words.length > 0 ? q : ""}
					/>
				</div>
			) : null}
			{res.ok && narrowed && res.data.items.length === 0 ? (
				<NoMatches
					clearHref={PATH}
					query={words.length > 0 ? q : ""}
					what="servers"
				/>
			) : null}
			{res.ok && !narrowed && res.data.items.length === 0 ? (
				<p className="rounded-lg bg-tint p-6 text-center text-muted-foreground text-sm">
					There are no sponsored server orders yet.
				</p>
			) : null}
			{res.ok && res.data.items.length > 0 ? (
				<AdminServerList first={res.data} limit={LIMIT} view={view} />
			) : null}
			{res.ok ? null : <StaffDenied status={res.status} />}
		</PageContainer>
	);
}
