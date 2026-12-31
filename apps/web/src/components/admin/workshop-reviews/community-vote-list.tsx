"use client";

import type {
	CommunityVoteQueueItem,
	CommunityVoteQueueResponse,
} from "@hype/contracts/community-votes";
import { Button } from "@hype/ui/components/button";
import {
	keepPreviousData,
	useInfiniteQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { VoteIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { STAFF_QUEUES_KEY } from "@/components/admin/admin-sidebar";
import { FilterBar, FilterChips } from "@/components/admin/kit/controls";
import { Person } from "@/components/admin/kit/person";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { EmptyState, Panel } from "@/components/admin/kit/surface";
import {
	IN_PLACE,
	useNothingHidden,
	useUrlFilters,
} from "@/components/admin/kit/use-url-filters";
import { Fold } from "@/components/core/fold";
import { Num } from "@/components/core/num";
import {
	InfiniteEnd,
	nextPageParam,
	uniqueItems,
} from "@/components/site/infinite-list";
import { Prose } from "@/components/site/prose";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { ReviewActions } from "@/components/workshop/review-actions";
import { ResultBars } from "@/components/workshop/vote-results";
import { api } from "@/lib/api-client";
import { changeLists } from "@/lib/instant-save";

import { WORKSHOP_REVIEWS_KEY } from "./review-bits";

const LIST_KEY = [...WORKSHOP_REVIEWS_KEY, "community-votes"] as const;

const CATEGORIES = [
	{ label: "All", value: "all" },
	{ label: "Bugs", value: "bug" },
	{ label: "Suggestions", value: "suggestion" },
	{ label: "Other", value: "none" },
] as const;

/** Address-bar filters; defaults stay out of it. */
const DEFAULTS = { category: "all" };

const EMPTY = {
	filtered: {
		hint: "Pick another category to see the rest.",
		title: "No vote matches",
	},
	none: {
		hint: "New votes from players show up here until a moderator accepts or closes them.",
		title: "No votes to review",
	},
};

/** Community votes nobody has reviewed yet, oldest first (#393). */
export function CommunityVoteList() {
	const [filters, setFilters, memory] = useUrlFilters(DEFAULTS, IN_PLACE);
	const category =
		CATEGORIES.find((c) => c.value === filters.category)?.value ?? "all";
	const client = useQueryClient();
	const query = useInfiniteQuery({
		getNextPageParam: (last: CommunityVoteQueueResponse) => nextPageParam(last),
		// nextPageParam reads cursor and numbered pages; this list sends cursors.
		initialPageParam: undefined as string | number | undefined,
		// The rows stay while the category changes, until the new ones arrive.
		placeholderData: keepPreviousData,
		queryFn: ({ pageParam }) =>
			api.get<CommunityVoteQueueResponse>("/api/admin/community-votes", {
				category: category === "all" ? undefined : category,
				cursor: pageParam,
			}),
		queryKey: [...LIST_KEY, category],
	});
	const items = uniqueItems(query.data?.pages, (vote) => vote.id);
	useNothingHidden(
		memory,
		query.isSuccess && !query.isPlaceholderData && items.length === 0
	);
	const empty = EMPTY[category === "all" ? "none" : "filtered"];
	const decided = (id: string) => {
		changeLists<CommunityVoteQueueItem>(
			client,
			LIST_KEY,
			(vote) => vote.id === id,
			() => null
		);
		client.invalidateQueries({ queryKey: STAFF_QUEUES_KEY });
		client.invalidateQueries({ queryKey: LIST_KEY });
	};
	return (
		<div className="space-y-3">
			<FilterBar>
				<FilterChips
					className="[&_button]:h-11"
					label="Category"
					onChange={(next) => setFilters({ category: next })}
					options={CATEGORIES}
					value={category}
				/>
			</FilterBar>
			<p className="text-muted-foreground text-sm">
				Oldest first. Accepting or closing a vote ends voting on it, and the
				player who made it is told.
			</p>
			<QueryState
				empty={
					<EmptyState
						action={
							category === "all" ? undefined : (
								<Button onClick={memory.reset} variant="outline">
									Show all votes
								</Button>
							)
						}
						hint={empty.hint}
						icon={VoteIcon}
						title={empty.title}
					/>
				}
				error={firstLoadError(query)}
				isEmpty={items.length === 0}
				loading={query.isPending}
				onRetry={query.refetch}
				skeleton={<SkeletonList className="h-80" count={3} />}
			>
				<ul className="grid gap-3">
					{items.map((vote) => (
						<li key={vote.id}>
							<VoteRow onChanged={() => decided(vote.id)} vote={vote} />
						</li>
					))}
				</ul>
				<InfiniteEnd
					count={items.length}
					noun="votes"
					query={query}
					skeletonClassName="h-80 rounded-xl"
				/>
			</QueryState>
		</div>
	);
}

/** One vote with its question, options and answers, and the buttons. */
function VoteRow({
	onChanged,
	vote,
}: {
	onChanged: () => void;
	vote: CommunityVoteQueueItem;
}) {
	return (
		<Panel className="grid gap-5">
			<VoteHead vote={vote} />
			<div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-8">
				<div className="grid min-w-0 content-start gap-5">
					{vote.descriptionHtml ? (
						<Fold limit={260}>
							<Prose html={vote.descriptionHtml} />
						</Fold>
					) : null}
					<Fold limit={420}>
						<Answers vote={vote} />
					</Fold>
				</div>
				<div className="grid min-w-0 content-start gap-4 lg:sticky lg:top-20 lg:self-start">
					<p className="text-muted-foreground text-sm">
						<Num className="font-semibold text-foreground" value={vote.votes} />{" "}
						{vote.votes === 1 ? "answer" : "answers"} so far
					</p>
					<div className="[&_a]:min-h-11 [&_button]:min-h-11">
						<ReviewActions
							apiPath={`/api/workshop/votes/${vote.id}`}
							closeDescription="Closing ends voting. The reason is shown on the vote."
							editHref={`/forum/votes/${vote.id}/edit`}
							noun="vote"
							onChanged={onChanged}
							permissions={{ canAccept: true, canClose: true, canEdit: true }}
						/>
					</div>
				</div>
			</div>
		</Panel>
	);
}

/** The options with their answers, or alone while players bet on them. */
function Answers({
	vote: { options, results },
}: {
	vote: CommunityVoteQueueItem;
}) {
	if (options.length === 0) {
		return (
			<p className="text-muted-foreground text-sm">This vote has no options.</p>
		);
	}
	if (results) {
		return <ResultBars results={results} />;
	}
	return (
		<div className="grid gap-3">
			<ul className="grid gap-2 text-sm">
				{options.map((option) => (
					<li className="break-words rounded-lg bg-tint p-3" key={option.id}>
						{option.text}
					</li>
				))}
			</ul>
			<p className="text-muted-foreground text-sm">
				Players can bet on this vote, so the results stay hidden until the bets
				close.
			</p>
		</div>
	);
}

/** What is asked, by whom, and until when. */
function VoteHead({ vote }: { vote: CommunityVoteQueueItem }) {
	const { author } = vote;
	return (
		<div className="grid min-w-0 gap-3">
			<span className="flex flex-wrap items-center gap-2">
				{vote.expired ? (
					<StatusPill>Ended</StatusPill>
				) : (
					<StatusPill dot tone="good">
						Running
					</StatusPill>
				)}
				{vote.category === "bug" ? (
					<StatusPill tone="bad">Bug</StatusPill>
				) : null}
				{vote.category === "suggestion" ? (
					<StatusPill tone="accent">Suggestion</StatusPill>
				) : null}
			</span>
			<h2 className="break-words font-semibold text-lg leading-tight">
				<Link
					className="rounded-md underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
					href={`/forum/votes/${vote.id}` as Route}
				>
					{vote.title}
				</Link>
			</h2>
			<div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-muted-foreground text-xs">
				<Person
					avatar={author.avatar}
					className="text-foreground text-sm"
					id={author.id}
					name={author.name}
					size="sm"
					steamId={author.steamId}
				/>
				<RelativeTime date={vote.createdAt} prefix="Asked" withTitle />
				{vote.endsAt ? (
					<RelativeTime
						date={vote.endsAt}
						prefix={vote.expired ? "Ended" : "Ends"}
						withTitle
					/>
				) : (
					<span>No end date</span>
				)}
			</div>
		</div>
	);
}
