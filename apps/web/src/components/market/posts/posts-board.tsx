"use client";

import { Button, buttonVariants } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { RememberedList } from "@/components/site/remembered-list";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useMe } from "@/hooks/use-me";

import { LoadMore, useCursorList } from "../use-cursor-list";
import { BoardFilterBar } from "./board-filters";
import {
	type BoardFilters,
	boardParams,
	boardUrl,
	filtersFromSearch,
	hasFilters,
	NO_FILTERS,
} from "./board-query";
import { PostCard } from "./post-card";
import { POSTS_KEY, type TradePost, type TradePostPage } from "./types";

function EmptyBoard({
	filtered,
	fulfil,
	signedIn,
	onClear,
}: {
	filtered: boolean;
	fulfil: boolean;
	signedIn: boolean;
	onClear: () => void;
}) {
	let title = "No open trade posts yet";
	let text = "Post what you have and what you want. Other players send offers.";
	if (fulfil) {
		title = "No post wants an item you own";
		text =
			"Nobody is asking for something in your inventory right now. Turn the filter off to see every post.";
	} else if (filtered) {
		title = "No posts match these filters";
		text = "Try another item name or remove a filter.";
	}
	return (
		<Empty className="rounded-xl bg-card">
			<EmptyHeader>
				<EmptyTitle>{title}</EmptyTitle>
				<EmptyDescription>{text}</EmptyDescription>
			</EmptyHeader>
			<EmptyContent>
				{filtered ? (
					<Button onClick={onClear} size="sm" variant="secondary">
						Clear filters
					</Button>
				) : null}
				{!filtered && signedIn ? (
					<Link
						className={buttonVariants({ size: "sm" })}
						href="/market/posts/new"
					>
						New trade post
					</Link>
				) : null}
			</EmptyContent>
		</Empty>
	);
}

/**
 * The trade posts board: filters on top, then one wide HAS → WANTS row per
 * post, recently bumped first. `initial` is a server-rendered first page
 * for `initialFilters`; without it (the Outpost's titan view) or for any
 * other filter set the board loads from the API.
 */
export function PostsBoard({
	initial,
	initialFilters,
}: {
	initial?: TradePostPage;
	initialFilters: BoardFilters;
}) {
	const { data: me } = useMe();
	const [filters, setFilters] = useState(initialFilters);
	// The name search waits for a pause in typing; the other filters apply at once.
	const q = useDebouncedValue(filters.q, 300);
	const applied = useMemo(() => ({ ...filters, q }), [filters, q]);
	const params = boardParams(applied);
	const key = JSON.stringify(params);
	const initialKey = JSON.stringify(boardParams(initialFilters));

	useEffect(() => {
		// Keep the address in step so a filtered board can be shared or reloaded.
		window.history.replaceState(null, "", boardUrl(applied));
	}, [applied]);

	/** Shows the saved filters and order, or the default ones (#1623). */
	const open = (href: string) => {
		const asked = new URL(href, window.location.origin).searchParams;
		setFilters(filtersFromSearch(Object.fromEntries(asked), Boolean(me)));
	};

	const { items, query } = useCursorList<TradePost>({
		initial: key === initialKey ? initial : undefined,
		params,
		path: "/api/market/posts",
		queryKey: [...POSTS_KEY, "board", key],
	});

	return (
		<RememberedList
			choices="quality sort fulfil"
			className="block"
			go={open}
			linkedBy="q has wants item user"
			name="trade-posts"
		>
			<div className="space-y-4">
				<BoardFilterBar
					filters={filters}
					onChange={setFilters}
					signedIn={Boolean(me)}
				/>
				<QueryState
					empty={
						<EmptyBoard
							filtered={hasFilters(applied)}
							fulfil={applied.fulfil}
							onClear={() => setFilters({ ...NO_FILTERS, sort: filters.sort })}
							signedIn={Boolean(me)}
						/>
					}
					error={firstLoadError(query)}
					errorTitle="Couldn't load the trade posts"
					isEmpty={items.length === 0}
					loading={query.isPending}
					onRetry={() => query.refetch()}
					skeleton={
						<div className="space-y-3">
							<SkeletonList className="h-44 rounded-xl" count={4} />
						</div>
					}
				>
					<ul className="space-y-3">
						{items.map((post) => (
							<li key={post.id}>
								<PostCard post={post} />
							</li>
						))}
					</ul>
					<div className="pt-1">
						<LoadMore noun="posts" query={query} restoreId="posts" />
					</div>
				</QueryState>
			</div>
		</RememberedList>
	);
}
