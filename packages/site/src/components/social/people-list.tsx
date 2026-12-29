"use client";

// One list of players in the profile's lists dialog: the rows, the empty and
// error states, and "Load more". Followers, Following, Friends and the friend
// requests all draw with it.
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import type { ReactNode } from "react";

import { MoreSkeleton } from "@/components/site/load-more";
import { QueryError, QueryView } from "@/components/site/query-state";
import { AuthorAvatar, AuthorLine } from "@/components/social/author";
import type { FollowRow } from "@/components/social/follow-queries";
import { PlayerLink } from "@/components/social/profile-hover";
import { SAMPLE_FOLLOWS } from "@/components/social/social-samples";

/** The part of an infinite query a list needs. */
interface PeopleQuery {
	data: { pages: { items: FollowRow[] }[] } | undefined;
	error: Error | null;
	fetchNextPage: () => unknown;
	hasNextPage: boolean;
	isFetchingNextPage: boolean;
	isFetchNextPageError: boolean;
	isPending: boolean;
	refetch: () => unknown;
}

/** A player with something under the name and buttons at the end. */
export function PersonRow({
	action,
	children,
	player,
}: {
	action: ReactNode;
	children?: ReactNode;
	player: FollowRow["player"];
}) {
	return (
		<li className="flex items-center gap-3 py-2">
			{/* The name next to it is the link that keyboards and readers use. */}
			<PlayerLink
				aria-hidden="true"
				className="shrink-0"
				steamId={player.steamId}
				tabIndex={-1}
			>
				<AuthorAvatar author={player} />
			</PlayerLink>
			<div className="min-w-0 flex-1">
				<AuthorLine author={player} stacked />
				{children}
			</div>
			{action}
		</li>
	);
}

export function PeopleList({
	children,
	empty,
	list,
}: {
	children: (row: FollowRow) => ReactNode;
	empty: { text: string; title: string };
	list: PeopleQuery;
}) {
	const rows = list.data?.pages.flatMap((page) => page.items) ?? [];
	const moreFailed = list.isFetchNextPageError && !list.isFetchingNextPage;
	return (
		<QueryView
			data={list.data ? rows : undefined}
			empty={
				<Empty>
					<EmptyHeader>
						<EmptyTitle>{empty.title}</EmptyTitle>
						<EmptyDescription>{empty.text}</EmptyDescription>
					</EmptyHeader>
				</Empty>
			}
			error={list.data ? null : list.error}
			errorTitle="Couldn't load this list"
			// A page can come back without rows (deleted accounts) and still have
			// a next one: then "Load more" shows, not the empty state.
			isEmpty={(loaded) => loaded.length === 0 && !list.hasNextPage}
			label="Loading players"
			loading={list.isPending}
			onRetry={() => list.refetch()}
			sample={SAMPLE_FOLLOWS}
		>
			{(shown) => (
				<>
					<ul className="space-y-1">{shown.map(children)}</ul>
					{list.isFetchingNextPage ? (
						<div className="pt-3">
							<MoreSkeleton className="h-10 rounded-lg" />
						</div>
					) : null}
					{moreFailed ? (
						<div className="pt-3">
							<QueryError
								error={list.error}
								onRetry={() => list.fetchNextPage()}
								title="Couldn't load more players"
							/>
						</div>
					) : null}
					{list.hasNextPage && !list.isFetchingNextPage && !moreFailed ? (
						<div className="flex justify-center pt-3">
							<Button
								onClick={() => list.fetchNextPage()}
								size="sm"
								variant="outline"
							>
								Load more
							</Button>
						</div>
					) : null}
				</>
			)}
		</QueryView>
	);
}
