"use client";

import { buttonVariants } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { ListReset } from "@hype/ui/components/list-reset";
import { Tabs, TabsList, TabsTrigger } from "@hype/ui/components/tabs";
import { useListMemory } from "@hype/ui/hooks/use-list-memory";
import { defineList, oneOf } from "@hype/ui/lib/list-memory";
import Link from "next/link";

import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";

import { LoadMore, useCursorList } from "../use-cursor-list";
import { PostAutoBump } from "./auto-bump";
import { BumpButton } from "./post-actions";
import { PostCard } from "./post-card";
import {
	POSTS_KEY,
	postHref,
	type TradePost,
	type TradePostPage,
	type TradePostStatus,
} from "./types";

type Filter = "all" | TradePostStatus;

const FILTERS: [Filter, string][] = [
	["all", "All"],
	["open", "Open"],
	["traded", "Traded"],
	["closed", "Closed"],
];

/** What the page keeps for the next visit (#1623). */
const MY_POSTS_LIST = defineList<{ status: Filter }>("my-trade-posts", {
	status: oneOf(
		FILTERS.map(([value]) => value),
		"all"
	),
});

const EMPTY_TEXT: Record<Filter, string> = {
	all: "You have not made a trade post yet. Post what you have and what you want for it.",
	closed: "None of your posts is closed.",
	open: "You have no open post on the board right now.",
	traded: "No post of yours has ended in an accepted offer yet.",
};

/** The caller's own posts in every state, newest first, with a quick bump on the open ones. */
export function MyPosts({ initial }: { initial?: TradePostPage }) {
	const { changed, pending, reset, set, values } = useListMemory(MY_POSTS_LIST);
	const filter = values.status;
	const { items, query } = useCursorList<TradePost>({
		initial: filter === "all" ? initial : undefined,
		params: filter === "all" ? undefined : { status: filter },
		path: "/api/market/posts/mine",
		queryKey: [...POSTS_KEY, "mine", filter],
	});
	return (
		<div className="space-y-4" {...pending}>
			<div className="flex flex-wrap items-center gap-2">
				<Tabs
					onValueChange={(v) => set({ status: v as Filter })}
					value={filter}
				>
					<TabsList>
						{FILTERS.map(([value, label]) => (
							<TabsTrigger key={value} value={value}>
								{label}
							</TabsTrigger>
						))}
					</TabsList>
				</Tabs>
				<ListReset changed={changed} onReset={reset} />
			</div>
			<QueryState
				empty={
					<Empty className="rounded-xl bg-card">
						<EmptyHeader>
							<EmptyTitle>Nothing here</EmptyTitle>
							<EmptyDescription>{EMPTY_TEXT[filter]}</EmptyDescription>
						</EmptyHeader>
						<EmptyContent>
							<Link
								className={buttonVariants({ size: "sm" })}
								href="/market/posts/new"
							>
								New trade post
							</Link>
						</EmptyContent>
					</Empty>
				}
				error={firstLoadError(query)}
				errorTitle="Couldn't load your trade posts"
				isEmpty={items.length === 0}
				loading={query.isPending}
				onRetry={() => query.refetch()}
				skeleton={
					<div className="space-y-3">
						<SkeletonList className="h-44 rounded-xl" count={3} />
					</div>
				}
			>
				<ul className="space-y-3">
					{items.map((post) => (
						<li key={post.id}>
							<PostCard
								actions={
									<>
										{post.status === "open" ? (
											<>
												<PostAutoBump post={post} />
												<BumpButton post={post} />
											</>
										) : null}
										<Link
											aria-label="Open this post"
											className={buttonVariants({
												size: "sm",
												variant: "secondary",
											})}
											href={postHref(post)}
											prefetch={false}
										>
											{post.status === "open" ? "Manage" : "View post"}
										</Link>
									</>
								}
								post={post}
							/>
						</li>
					))}
				</ul>
				<div className="pt-1">
					<LoadMore noun="posts" query={query} restoreId="my-posts" />
				</div>
			</QueryState>
		</div>
	);
}
