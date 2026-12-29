"use client";

// Who gave a post or a forum thread its awards (#172), newest first: a dialog
// on desktop, the bottom drawer on phones, built like the Likes list.
import {
	AWARD_GIVERS_PAGE,
	AWARDS,
	type AwardId,
	awardOf,
} from "@hype/contracts/awards";
import type { AwardGiver, AwardGiversPage } from "@hype/contracts/post-extras";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { MoreSkeleton } from "@/components/site/load-more";
import { QueryError, QueryView } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { AuthorAvatar, AuthorLine } from "./author";
import { AwardIcon } from "./award-mark";
import { MoreWhenSeen } from "./more-when-seen";
import { PlayerLink } from "./profile-hover";
import { SAMPLE_FOLLOWS } from "./social-samples";
import type { AuthorSummary } from "./types";

type GiverRow = AwardGiver<AuthorSummary>;

const SAMPLE: GiverRow[] = SAMPLE_FOLLOWS.map(({ player, since }, i) => ({
	award: (AWARDS[i % AWARDS.length] ?? AWARDS[0]).id,
	givenAt: since,
	id: player.steamId,
	player,
}));

function AwardName({ award }: { award: AwardId }) {
	return (
		<span className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full bg-tint px-2.5 font-medium text-xs">
			<AwardIcon award={award} className="size-4" />
			{awardOf(award)?.name}
		</span>
	);
}

function Row({ row }: { row: GiverRow }) {
	const { player } = row;
	return (
		<li className="flex items-center gap-3 py-1.5">
			{/* The name next to it is the link that keyboards and readers use. */}
			<PlayerLink
				aria-hidden="true"
				className="shrink-0"
				steamId={player.steamId}
				tabIndex={-1}
			>
				<AuthorAvatar author={player} className="size-11" size="lg" />
			</PlayerLink>
			<div className="min-w-0 flex-1">
				<AuthorLine
					author={player}
					className="[&_a]:font-bold [&_a]:text-[15px]"
					showLevel={false}
					stacked
				/>
				<p className="text-muted-foreground text-sm">
					<RelativeTime date={row.givenAt} withTitle />
				</p>
			</div>
			<AwardName award={row.award} />
		</li>
	);
}

function GiversList({ address, open }: { address: string; open: boolean }) {
	const list = useInfiniteQuery({
		enabled: open,
		getNextPageParam: (last: AwardGiversPage<AuthorSummary>) =>
			last.nextCursor ?? undefined,
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) =>
			api.get<AwardGiversPage<AuthorSummary>>(`${address}/awards`, {
				cursor: pageParam,
				limit: AWARD_GIVERS_PAGE,
			}),
		queryKey: ["awards", address],
	});
	const rows = list.data?.pages.flatMap((page) => page.items) ?? [];
	return (
		<QueryView
			data={list.data ? rows : undefined}
			empty={
				<Empty>
					<EmptyHeader>
						<EmptyTitle>Nobody to show</EmptyTitle>
						<EmptyDescription>
							The players who gave these awards can't be shown to you.
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			}
			error={list.data ? null : list.error}
			errorTitle="Couldn't load the awards"
			isEmpty={(loaded) => loaded.length === 0 && !list.hasNextPage}
			label="Loading awards"
			loading={list.isPending}
			onRetry={() => list.refetch()}
			sample={SAMPLE}
		>
			{(shown) => (
				<>
					<ul>
						{shown.map((row) => (
							<Row key={row.id} row={row} />
						))}
					</ul>
					{list.isFetchingNextPage ? (
						<MoreSkeleton className="h-11 rounded-lg" />
					) : null}
					{list.isFetchNextPageError && !list.isFetchingNextPage ? (
						<QueryError
							error={list.error}
							onRetry={() => list.fetchNextPage()}
							title="Couldn't load more awards"
						/>
					) : null}
					{list.hasNextPage &&
					!(list.isFetchingNextPage || list.isFetchNextPageError) ? (
						<MoreWhenSeen onMore={() => list.fetchNextPage()} />
					) : null}
				</>
			)}
		</QueryView>
	);
}

export function AwardGiversDialog({
	address,
	onOpenChange,
	open,
}: {
	/** The API address of the post or thread. */
	address: string;
	onOpenChange: (open: boolean) => void;
	open: boolean;
}) {
	const popupRef = useRef<HTMLDivElement>(null);
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent
				className="max-h-[min(620px,80dvh)] content-start gap-3 sm:max-w-[440px]"
				// Focus the window itself: a player's name opens their card on focus.
				initialFocus={popupRef}
				ref={popupRef}
			>
				<DialogHeader>
					<DialogTitle className="text-center font-bold text-base">
						Awards
					</DialogTitle>
					<DialogDescription className="sr-only">
						Players who gave awards, newest first.
					</DialogDescription>
				</DialogHeader>
				<div className="min-h-48">
					<GiversList address={address} open={open} />
				</div>
			</DialogContent>
		</Dialog>
	);
}
