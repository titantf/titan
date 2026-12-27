"use client";

import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import {
	type InfiniteData,
	useInfiniteQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { InfiniteEnd, uniqueItems } from "@/components/site/infinite-list";
import { QueryState } from "@/components/site/query-state";
import { AuthorAvatar } from "@/components/social/author";
import { BoxComposer } from "@/components/social/box-composer";
import { FeedSkeleton } from "@/components/social/feed-skeleton";
import { PostCard } from "@/components/social/post-card";
import type { FeedPost } from "@/components/social/types";
import {
	HideAgainButton,
	ReportedNotice,
	useReportedFold,
} from "@/components/support/reported-fold";
import { api } from "@/lib/api-client";
import "@/announce.css";

interface WallPage {
	items: FeedPost[];
	nextCursor: string | null;
}

const PAGE = 15;

function WallPost({
	onDeleted,
	post,
}: {
	onDeleted: (id: string) => void;
	post: FeedPost;
}) {
	const fold = useReportedFold(post.fold);
	// Reported (#201): folded until "Show anyway".
	if (fold.folded && fold.reason) {
		return (
			<div className="flex gap-3 px-4 py-3">
				{post.author ? <AuthorAvatar author={post.author} /> : null}
				<ReportedNotice
					className="flex-1 self-start"
					onShow={fold.show}
					reason={fold.reason}
				/>
			</div>
		);
	}
	return (
		<PostCard
			inGuestbook
			onDeleted={onDeleted}
			onReported={fold.reported}
			post={post}
			strip={
				fold.canHide ? (
					<div className="-mb-2 flex justify-end px-4 pt-2">
						<HideAgainButton onHide={fold.hide} />
					</div>
				) : null
			}
		/>
	);
}

/**
 * The profile's Guestbook tab: the posts written on this profile (#1552), as
 * in the feed, and the feed's composer, which writes here.
 */
export function ProfileWall({
	name,
	steamId,
}: {
	name: string;
	steamId: string;
}) {
	const queryClient = useQueryClient();
	const key = ["social", "wall", steamId] as const;
	const wall = useInfiniteQuery({
		getNextPageParam: (last: WallPage) => last.nextCursor ?? undefined,
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) =>
			api.get<WallPage>(`/api/social/profiles/${steamId}/comments`, {
				cursor: pageParam,
				limit: PAGE,
			}),
		queryKey: key,
	});
	const setPages = (fn: (items: FeedPost[], i: number) => FeedPost[]) =>
		queryClient.setQueryData<InfiniteData<WallPage>>(key, (old) =>
			old
				? {
						...old,
						pages: old.pages.map((p, i) => ({ ...p, items: fn(p.items, i) })),
					}
				: old
		);
	const drop = (id: string) =>
		setPages((list) => list.filter((x) => x.id !== id));
	const items = uniqueItems(wall.data?.pages, (p) => p.id);
	return (
		<div>
			<BoxComposer
				guestbook={{ name, steamId }}
				onPosted={(post) =>
					setPages((list, i) => (i === 0 ? [post, ...list] : list))
				}
			/>
			<QueryState
				empty={
					<Empty className="border border-dashed">
						<EmptyHeader>
							<EmptyTitle>Nothing in the guestbook yet</EmptyTitle>
							<EmptyDescription>Be the first to write in it.</EmptyDescription>
						</EmptyHeader>
					</Empty>
				}
				error={wall.data ? null : wall.error}
				errorTitle="Couldn't load the guestbook"
				isEmpty={items.length === 0}
				loading={wall.isPending}
				onRetry={() => wall.refetch()}
				skeleton={<FeedSkeleton />}
			>
				{items.map((post) => (
					<WallPost key={post.id} onDeleted={drop} post={post} />
				))}
			</QueryState>
			{wall.data ? (
				<InfiniteEnd count={items.length} noun="posts" query={wall} />
			) : null}
		</div>
	);
}
