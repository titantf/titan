import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Input } from "@hype/ui/components/input";
import { SearchIcon } from "lucide-react";
import type { Metadata, Route } from "next";

import { ForumVotesPage } from "@/components/forum/forum-votes-page";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { NoMatches } from "@/components/site/list-search-states";
import { SectionVisit } from "@/components/site/section-visit";
import type {
	VoteBoard,
	VoteCard as VoteCardData,
} from "@/components/workshop/types";
import { VoteCard } from "@/components/workshop/vote-card";
import {
	parseVoteCategory,
	VoteCategoryFilter,
} from "@/components/workshop/vote-category-filter";
import { VOTES_PAGES } from "@/config/workshop-pages";
import { apiGet } from "@/lib/api";
import {
	type PageSearchParams,
	paramOf,
	searchQueryOf,
} from "@/lib/search-query";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata(VOTES_PAGES.all);

/** The longest search the API takes. */
const SEARCH_MAX = 100;

function Column({ title, votes }: { title: string; votes: VoteCardData[] }) {
	return (
		<section className="space-y-3">
			<h2 className="font-medium text-sm">
				{title} <span className="text-muted-foreground">({votes.length})</span>
			</h2>
			{votes.length === 0 ? (
				<Empty className="bg-tint">
					<EmptyHeader>
						<EmptyTitle>Nothing here</EmptyTitle>
						<EmptyDescription>No {title.toLowerCase()} votes.</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : (
				<div className="grid gap-3">
					{votes.map((v) => (
						<VoteCard key={v.id} vote={v} />
					))}
				</div>
			)}
		</section>
	);
}

/** Featured votes on top, then the open and the closed ones side by side. */
function Board({ board }: { board: VoteBoard }) {
	return (
		<>
			{board.featured.length > 0 ? (
				<section className="mb-8 space-y-3">
					<h2 className="font-medium text-sm">Featured</h2>
					<div className="grid gap-3 md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
						{board.featured.map((v) => (
							<VoteCard key={v.id} vote={v} />
						))}
					</div>
				</section>
			) : null}
			<div className="grid gap-8 md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
				<Column title="Open" votes={board.open} />
				<Column title="Closed" votes={board.closed} />
			</div>
		</>
	);
}

export default async function VotesPage({
	searchParams,
}: {
	searchParams: Promise<PageSearchParams>;
}) {
	const params = await searchParams;
	const search = searchQueryOf(params, "search").slice(0, SEARCH_MAX);
	const category = parseVoteCategory(paramOf(params, "category"));
	const board = await apiGet<VoteBoard>("/api/workshop/votes", {
		category,
		search: search || undefined,
	});
	const found =
		board.featured.length + board.open.length + board.closed.length > 0;
	const narrowed = Boolean(category || search);
	return (
		<ForumVotesPage
			description="Community questions on ideas, maps and rules. Vote, earn payouts and use voting tickets to back your choice."
			title={VOTES_PAGES.all.title}
		>
			<JsonLd
				data={breadcrumbList([
					{ name: "Forum", path: "/forum" },
					{ name: VOTES_PAGES.all.title, path: VOTES_PAGES.all.path },
				])}
			/>
			<form action={VOTES_PAGES.all.path} className="mb-4 flex max-w-md gap-2">
				{category ? (
					<input name="category" type="hidden" value={category} />
				) : null}
				<Input
					aria-label="Search votes"
					defaultValue={search}
					maxLength={SEARCH_MAX}
					name="search"
					placeholder="Search votes…"
				/>
				<Button aria-label="Search" size="icon" type="submit" variant="outline">
					<SearchIcon />
				</Button>
			</form>
			<VoteCategoryFilter category={category} search={search || undefined} />
			<SectionVisit section="votes">
				{narrowed && !found ? (
					<NoMatches
						clearHref={VOTES_PAGES.all.path as Route}
						query={search}
						what="votes"
					/>
				) : (
					<Board board={board} />
				)}
			</SectionVisit>
		</ForumVotesPage>
	);
}
