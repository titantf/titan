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
import { MyTicketList } from "@/components/support/my-ticket-list";
import { pageParam } from "@/components/support/page-links";
import { load } from "@/components/support/server-api";
import { SupportTabs } from "@/components/support/support-tabs";
import { sectionImage } from "@/lib/og/sections";
import { type PageSearchParams, searchQueryOf } from "@/lib/search-query";
import { privateMetadata } from "@/lib/seo";

export const metadata: Metadata = privateMetadata({
	description:
		"Your tickets, reports, applications, orders and appeals on titan.tf, the open ones first.",
	image: sectionImage("support"),
	path: "/tickets",
	title: "My requests",
});

const PAGE_SIZE = 25;

export default async function TicketsPage({
	searchParams,
}: {
	searchParams: Promise<PageSearchParams>;
}) {
	const params = await searchParams;
	const q = searchQueryOf(params);
	const words = searchWords(q);
	const searching = words.length > 0;
	// The list scrolls on by itself; a ?page= link (no script) starts there.
	const res = await load<PageResult<TicketListItem>>("/api/support/tickets", {
		limit: PAGE_SIZE,
		page: pageParam(params.page),
		q: searching ? q : undefined,
	});
	// Nothing to search before the first request.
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
				description="Your tickets, reports, applications, orders and appeals. Open ones first."
				title="My requests"
			/>
			{res.ok ? null : (
				<SignInRequired description="Sign in with Steam to see your requests." />
			)}
			{res.ok && showSearch ? (
				<div className="mb-4 max-w-xl space-y-2">
					<ListSearch
						label="Search your requests"
						placeholder="Search subject, category, number"
					/>
					<SearchSummary
						clearHref="/tickets"
						count={res.data.total}
						noun={["request", "requests"]}
						query={searching ? q : ""}
					/>
				</div>
			) : null}
			{res.ok && searching && res.data.items.length === 0 ? (
				<NoMatches clearHref="/tickets" query={q} what="requests" />
			) : null}
			{res.ok && !searching && res.data.items.length === 0 ? (
				<Empty className="border border-dashed">
					<EmptyHeader>
						<EmptyTitle>You have no requests</EmptyTitle>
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
				<MyTicketList
					first={res.data}
					limit={PAGE_SIZE}
					q={searching ? q : undefined}
				/>
			) : null}
		</PageContainer>
	);
}
