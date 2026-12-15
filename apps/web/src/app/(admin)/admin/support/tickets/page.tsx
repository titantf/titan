import type { PageResult } from "@hype/contracts/pagination";
import type { TicketListItem } from "@hype/contracts/support";
import { Input } from "@hype/ui/components/input";
import { cn } from "@hype/ui/lib/utils";
import type { Metadata } from "next";
import Link from "next/link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { adminTicketPath } from "@/components/support/format";
import { PageLinks, pageParam } from "@/components/support/page-links";
import { load } from "@/components/support/server-api";
import { StaffDenied } from "@/components/support/staff-denied";
import { TicketTable } from "@/components/support/ticket-table";

export const metadata: Metadata = { title: "Support Tickets" };

const TABS = ["open", "closed", "all"] as const;

export default async function AdminTicketsPage({
	searchParams,
}: {
	searchParams: Promise<{ status?: string; q?: string; page?: string }>;
}) {
	const sp = await searchParams;
	const status = TABS.find((t) => t === sp.status) ?? "open";
	const page = pageParam(sp.page);
	const res = await load<PageResult<TicketListItem> & { openCount: number }>(
		"/api/support/admin/tickets",
		{ limit: 25, page, q: sp.q || undefined, status }
	);
	return (
		<PageContainer>
			<PageHeader
				description={res.ok ? `${res.data.openCount} open` : undefined}
				title="Support Tickets"
			/>
			{res.ok ? (
				<div className="space-y-3">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div className="flex gap-1 rounded-lg bg-muted p-[3px]">
							{TABS.map((t) => (
								<Link
									className={cn(
										"rounded-md px-2.5 py-1 text-sm capitalize",
										t === status
											? "bg-background shadow-sm"
											: "text-muted-foreground"
									)}
									href={{
										pathname: "/admin/support/tickets",
										query: { q: sp.q, status: t },
									}}
									key={t}
								>
									{t}
								</Link>
							))}
						</div>
						<form action="/admin/support/tickets" className="w-full max-w-xs">
							<input name="status" type="hidden" value={status} />
							<Input
								aria-label="Search tickets"
								defaultValue={sp.q}
								name="q"
								placeholder="Search # / subject / category"
								type="search"
							/>
						</form>
					</div>
					{res.data.items.length === 0 ? (
						<p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground text-sm">
							There are no support tickets. All clear.
						</p>
					) : (
						<TicketTable
							hrefFor={adminTicketPath}
							items={res.data.items}
							showOwner
						/>
					)}
					<PageLinks
						page={res.data.page}
						pages={res.data.pages}
						pathname="/admin/support/tickets"
						query={{ q: sp.q, status }}
					/>
				</div>
			) : (
				<StaffDenied status={res.status} />
			)}
		</PageContainer>
	);
}
