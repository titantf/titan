import type { PageResult } from "@hype/contracts/pagination";
import { searchWords } from "@hype/contracts/search-words";
import type { TicketListItem } from "@hype/contracts/support";
import { buttonVariants } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { PlusIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { ticketPath } from "@/components/support/format";
import { PageLinks, pageParam } from "@/components/support/page-links";
import { load } from "@/components/support/server-api";
import { SupportTabs } from "@/components/support/support-tabs";
import { TicketTable } from "@/components/support/ticket-table";

export const metadata: Metadata = {
	description: "Your support tickets.",
	title: "Support Tickets",
};

export default async function TicketsPage({
	searchParams,
}: {
	searchParams: Promise<{ page?: string; q?: string; success?: string }>;
}) {
	const { page, q = "" } = await searchParams;
	const words = searchWords(q);
	const searching = words.length > 0;
	const res = await load<PageResult<TicketListItem>>("/api/support/tickets", {
		limit: 25,
		page: pageParam(page),
		q: searching ? q.trim() : undefined,
	});
	// Nothing to search before the first ticket.
	const showSearch = searching || (res.ok && res.data.items.length > 0);
	return (
		<PageContainer>
			<SupportTabs />
			<PageHeader
				actions={
					<Link className={buttonVariants({ size: "sm" })} href="/tickets/new">
						<PlusIcon /> New ticket
					</Link>
				}
				description="Open tickets first, newest first."
				title="Support Tickets"
			/>
			{res.ok ? null : (
				<SignInRequired description="Sign in with Steam to view your support tickets." />
			)}
			{res.ok && showSearch ? (
				<div className="mb-4 max-w-xl space-y-2">
					<ListSearch
						label="Search your tickets"
						placeholder="Search tickets by subject, category or number"
					/>
					<SearchSummary
						clearHref="/tickets"
						count={res.data.total}
						noun={["ticket", "tickets"]}
						query={searching ? q : ""}
					/>
				</div>
			) : null}
			{res.ok && searching && res.data.items.length === 0 ? (
				<NoMatches clearHref="/tickets" query={q} what="tickets" />
			) : null}
			{res.ok && !searching && res.data.items.length === 0 ? (
				<Empty className="border border-dashed">
					<EmptyHeader>
						<EmptyTitle>You have no support tickets</EmptyTitle>
						<EmptyDescription>
							Have a question or a problem? Our staff is here to help.
						</EmptyDescription>
					</EmptyHeader>
					<EmptyContent>
						<Link
							className={buttonVariants({ size: "sm", variant: "outline" })}
							href="/tickets/new"
						>
							Open a ticket
						</Link>
					</EmptyContent>
				</Empty>
			) : null}
			{res.ok && res.data.items.length > 0 ? (
				<div className="space-y-3">
					<TicketTable
						hrefFor={ticketPath}
						items={res.data.items}
						words={words}
					/>
					<PageLinks
						page={res.data.page}
						pages={res.data.pages}
						pathname="/tickets"
						query={{ q: searching ? q.trim() : undefined }}
					/>
				</div>
			) : null}
		</PageContainer>
	);
}
