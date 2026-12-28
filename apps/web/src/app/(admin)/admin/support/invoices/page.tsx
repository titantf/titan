import { pickFilter, pickOption } from "@hype/contracts/list-options";
import type { PageResult } from "@hype/contracts/pagination";
import { searchWords } from "@hype/contracts/search-words";
import {
	INVOICE_SORTS,
	INVOICE_STATUS_OPTIONS,
} from "@hype/contracts/staff-list-options";
import type { InvoiceRow } from "@hype/contracts/support";
import { buttonVariants } from "@hype/ui/components/button";
import { PlusIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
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
import { AdminInvoiceList } from "@/components/support/admin-invoice-list";
import { pageParam } from "@/components/support/page-links";
import { load } from "@/components/support/server-api";
import { StaffDenied } from "@/components/support/staff-denied";

export const metadata: Metadata = { title: "Server invoices" };

const PATH = "/admin/support/invoices";
const LIMIT = 50;

export default async function AdminInvoicesPage({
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
	const sort = pickOption(sp.sort, INVOICE_SORTS, "newest");
	const status = pickFilter(sp.status, INVOICE_STATUS_OPTIONS);
	// Search, order and status, kept by the page links.
	const view = {
		q: q || undefined,
		sort: sort === "newest" ? undefined : sort,
		status,
	};
	const res = await load<PageResult<InvoiceRow>>(
		"/api/support/admin/startups/invoices",
		{ ...view, limit: LIMIT, page }
	);
	const narrowed = words.length > 0 || status !== undefined;
	return (
		<PageContainer>
			<PageHeader
				actions={
					<Link
						className={buttonVariants({ size: "sm" })}
						href="/admin/support/invoices/new"
					>
						<PlusIcon /> New invoice
					</Link>
				}
				description="Bills for sponsored servers. Only owners see this page."
				title="Server invoices"
			/>
			{res.ok ? (
				<div className="space-y-3">
					<div className="space-y-2">
						<ListToolbar
							search={
								<ListSearch
									label="Search invoices"
									placeholder="Number, sponsor or SteamID"
								/>
							}
						>
							<ListFilter
								allLabel="All statuses"
								label="Status"
								options={INVOICE_STATUS_OPTIONS}
								param="status"
								value={status ?? ""}
							/>
							<ListSort
								defaultValue="newest"
								options={INVOICE_SORTS}
								value={sort}
							/>
							<ClearListFilters params={["status"]} />
						</ListToolbar>
						<SearchSummary
							clearHref={PATH}
							count={res.data.total}
							noun={["invoice", "invoices"]}
							query={words.length > 0 ? q : ""}
						/>
					</div>
					{res.data.items.length === 0 && narrowed ? (
						<NoMatches
							clearHref={PATH}
							query={words.length > 0 ? q : ""}
							what="invoices"
						/>
					) : (
						<AdminInvoiceList
							first={res.data}
							hrefQuery={view}
							limit={LIMIT}
							q={q}
							sort={view.sort}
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
