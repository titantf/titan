"use client";

// The Likes list of a post (#800): who liked it, the players you follow first,
// then everyone, newest first in each. A dialog on desktop, the bottom drawer
// on phones (the site Dialog does both). Each row links to the player and has
// a follow button that shares the player's follow state with the rest of the
// site, so a follow made here holds after the list closes.
import {
	POST_LIKES_PAGE,
	type PostLikeEntry,
	type PostLikesPage,
} from "@hype/contracts/follows";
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
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { MoreSkeleton } from "@/components/site/load-more";
import { QueryError, QueryView } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { AuthorAvatar, AuthorLine } from "./author";
import { FollowButton } from "./follow-button";
import {
	type FollowLink,
	followKeys,
	useViewerSteamId,
	withKnownBell,
} from "./follow-queries";
import { MoreWhenSeen } from "./more-when-seen";
import { PlayerLink } from "./profile-hover";
import { SAMPLE_FOLLOWS } from "./social-samples";
import type { AuthorSummary } from "./types";

type LikeRow = PostLikeEntry<AuthorSummary>;

const SAMPLE: LikeRow[] = SAMPLE_FOLLOWS.map(({ since, ...row }) => ({
	...row,
	likedAt: since,
}));

/** The post's likers, a page at a time; each row seeds its player's follow state. */
function usePostLikes(postId: string, enabled: boolean) {
	const queryClient = useQueryClient();
	const viewer = useViewerSteamId();
	return useInfiniteQuery({
		enabled,
		getNextPageParam: (last: PostLikesPage<AuthorSummary>) =>
			last.nextCursor ?? undefined,
		initialPageParam: undefined as string | undefined,
		queryFn: async ({ pageParam }) => {
			const page = await api.get<PostLikesPage<AuthorSummary>>(
				`/api/social/posts/${postId}/likes`,
				{ cursor: pageParam, limit: POST_LIKES_PAGE }
			);
			// As the follow lists do: a follow on its way keeps its own state.
			for (const row of viewer ? page.items : []) {
				const id = row.player.steamId;
				if (queryClient.isMutating({ mutationKey: followKeys.set(id) }) === 0) {
					const link = {
						followedBy: row.followsYou,
						following: row.following,
					};
					queryClient.setQueryData<FollowLink>(followKeys.status(id), (known) =>
						withKnownBell(link, known)
					);
				}
			}
			return page;
		},
		queryKey: ["social", "post-likes", postId],
	});
}

function Row({ row, me }: { row: LikeRow; me: boolean }) {
	const { player } = row;
	const seed = { followedBy: row.followsYou, following: row.following };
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
				{/* No level: beside the wide button it cuts names short. */}
				<AuthorLine
					author={player}
					className="[&_a]:font-bold [&_a]:text-[15px]"
					showLevel={false}
					stacked
				/>
				{me ? <p className="text-muted-foreground text-sm">You</p> : null}
				{!me && row.followsYou ? (
					<p className="text-muted-foreground text-sm">Follows you</p>
				) : null}
			</div>
			{me ? null : (
				<FollowButton
					className="h-[34px] w-[108px] rounded-lg"
					seed={seed}
					steamId={player.steamId}
				/>
			)}
		</li>
	);
}

function Group({
	title,
	rows,
	viewer,
}: {
	title: string | null;
	rows: LikeRow[];
	viewer: string | null;
}) {
	if (rows.length === 0) {
		return null;
	}
	return (
		<section>
			{title ? (
				<h3 className="pt-2 pb-1 font-semibold text-muted-foreground text-xs uppercase tracking-wide">
					{title}
				</h3>
			) : null}
			<ul>
				{rows.map((row) => (
					<Row
						key={row.player.steamId}
						me={row.player.steamId === viewer}
						row={row}
					/>
				))}
			</ul>
		</section>
	);
}

function LikesList({ postId, open }: { postId: string; open: boolean }) {
	const viewer = useViewerSteamId();
	const list = usePostLikes(postId, open);
	// A player unfollowed while the list is open comes again further down.
	const rows = [
		...new Map(
			(list.data?.pages ?? [])
				.flatMap((page) => page.items)
				.reverse()
				.map((row) => [row.player.steamId, row])
		).values(),
	].reverse();
	return (
		<QueryView
			data={list.data ? rows : undefined}
			empty={
				<Empty>
					<EmptyHeader>
						<EmptyTitle>No likes yet</EmptyTitle>
						<EmptyDescription>
							When someone likes this post, they show up here.
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			}
			error={list.data ? null : list.error}
			errorTitle="Couldn't load the likes"
			isEmpty={(loaded) => loaded.length === 0 && !list.hasNextPage}
			label="Loading likes"
			loading={list.isPending}
			onRetry={() => list.refetch()}
			sample={SAMPLE}
		>
			{(shown) => {
				// The server sends the players you follow first: only they are
				// followed when the list loads.
				const followed = shown.filter((row) => row.following);
				const everyone = shown.filter((row) => !row.following);
				const titled = followed.length > 0;
				return (
					<div className="space-y-2">
						<Group rows={followed} title="People you follow" viewer={viewer} />
						<Group
							rows={everyone}
							title={titled ? "Everyone" : null}
							viewer={viewer}
						/>
						{list.isFetchingNextPage ? (
							<MoreSkeleton className="h-11 rounded-lg" />
						) : null}
						{list.isFetchNextPageError && !list.isFetchingNextPage ? (
							<QueryError
								error={list.error}
								onRetry={() => list.fetchNextPage()}
								title="Couldn't load more likes"
							/>
						) : null}
						{list.hasNextPage &&
						!(list.isFetchingNextPage || list.isFetchNextPageError) ? (
							<MoreWhenSeen onMore={() => list.fetchNextPage()} />
						) : null}
					</div>
				);
			}}
		</QueryView>
	);
}

export function PostLikesDialog({
	postId,
	open,
	onOpenChange,
}: {
	postId: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const popupRef = useRef<HTMLDivElement>(null);
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent
				className="max-h-[min(620px,80dvh)] content-start gap-3 sm:max-w-[440px]"
				// Focus the window itself. The first control inside is a player's
				// name, and focus opens their profile card over the list.
				initialFocus={popupRef}
				ref={popupRef}
			>
				<DialogHeader>
					<DialogTitle className="text-center font-bold text-base">
						Likes
					</DialogTitle>
					<DialogDescription className="sr-only">
						Players who liked this post, the ones you follow first.
					</DialogDescription>
				</DialogHeader>
				<div className="min-h-48">
					<LikesList open={open} postId={postId} />
				</div>
			</DialogContent>
		</Dialog>
	);
}
