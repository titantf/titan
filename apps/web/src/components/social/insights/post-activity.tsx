"use client";

// Post activity, for the post's author only (#790): the post, its likes and
// views, then everyone who liked it with a Follow button. A dialog on a
// computer, a bottom sheet on a phone.
import { htmlToPlainText } from "@hype/contracts/html-text";
import type { PostActivitySort } from "@hype/contracts/social-insights";
import { BottomSheet, SheetBody } from "@hype/ui/components/bottom-sheet";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { ListReset } from "@hype/ui/components/list-reset";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useListMemory } from "@hype/ui/hooks/use-list-memory";
import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { defineList, oneOf } from "@hype/ui/lib/list-memory";
import { BarChart3Icon, ChevronRightIcon, HeartIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Num } from "@/components/core/num";
import { PlayerRole } from "@/components/player/player-level";
import { QueryError } from "@/components/site/query-state";
import { AuthorAvatar } from "@/components/social/author";
import { FollowButton } from "@/components/social/follow-button";
import { PlayerLink } from "@/components/social/profile-hover";
import { TimeAgo } from "@/components/social/time-ago";
import type { AuthorSummary, FeedPost } from "@/components/social/types";
import { usePostActivity } from "./insights-queries";
import { PickMenu } from "./pick-menu";
import { insightsHref } from "./post-insights-card";

const SORT_LABEL: Record<PostActivitySort, string> = {
	newest: "Newest",
	oldest: "Oldest",
};

/** What the list keeps for the next visit (#1623). */
const ACTIVITY_LIST = defineList<{ sort: PostActivitySort }>("post-activity", {
	sort: oneOf(["newest", "oldest"], "newest"),
});

/** The post or reply the list is about; `html` or its plain `text`. */
export type ActivityPost = Pick<FeedPost, "id" | "likeCount"> &
	Partial<Pick<FeedPost, "author" | "html">> & {
		/** Its insights page, when that isn't the post's own. */
		insights?: string;
		text?: string;
	};

function Preview({ post }: { post: ActivityPost }) {
	const text = post.text ?? htmlToPlainText(post.html ?? "");
	return (
		<div className="flex gap-2.5 rounded-xl bg-tint p-3">
			{post.author ? <AuthorAvatar author={post.author} size="sm" /> : null}
			<div className="min-w-0">
				{post.author ? (
					<p className="flex items-center gap-1.5 font-semibold text-sm">
						<span className="min-w-0 truncate">{post.author.name}</span>
						<PlayerRole marks steamId={post.author.steamId} />
					</p>
				) : null}
				<p className="line-clamp-2 text-muted-foreground text-sm">
					{text || "Photo"}
				</p>
			</div>
		</div>
	);
}

function Row({
	icon,
	label,
	children,
}: {
	icon: ReactNode;
	label: string;
	children: ReactNode;
}) {
	return (
		<div className="flex min-h-11 items-center gap-3 border-b text-sm">
			{icon}
			<span className="font-semibold">{label}</span>
			<span className="ml-auto flex items-center gap-1 text-muted-foreground">
				{children}
			</span>
		</div>
	);
}

function ActivityBody({ post }: { post: ActivityPost }) {
	const { changed, reset, set, values } = useListMemory(ACTIVITY_LIST);
	const { sort } = values;
	const activity = usePostActivity(post.id, sort, true);
	const pages = activity.data?.pages ?? [];
	const [first] = pages;
	const items = pages.flatMap((p) => p.items);
	const ownInsights: string = insightsHref(post.id);
	return (
		<div className="space-y-3">
			<div className="flex justify-end gap-2">
				<ListReset changed={changed} onReset={reset} />
				<PickMenu
					align="end"
					labels={SORT_LABEL}
					onChange={(next) => set({ sort: next })}
					title="Sort"
					value={sort}
				/>
			</div>
			<Preview post={post} />
			<div>
				<Row icon={<HeartIcon aria-hidden className="size-4" />} label="Likes">
					<Num value={first?.likes ?? post.likeCount} />
				</Row>
				<Link
					className="block hover:bg-muted/50"
					href={(post.insights ?? ownInsights) as Route}
				>
					<Row
						icon={<BarChart3Icon aria-hidden className="size-4" />}
						label="Insights"
					>
						<Num value={first?.views ?? 0} /> views
						<ChevronRightIcon aria-hidden className="size-4" />
					</Row>
				</Link>
			</div>
			{activity.isPending ? (
				<Skeleton aria-label="Loading likes" className="h-24 w-full" />
			) : null}
			{activity.isError && !first ? (
				<QueryError
					className="rounded-xl bg-tint p-4"
					error={activity.error}
					onRetry={() => activity.refetch()}
					title="Couldn't load the likes"
				/>
			) : null}
			{first && items.length === 0 ? (
				<p className="py-4 text-center text-muted-foreground text-sm">
					No likes yet.
				</p>
			) : null}
			<ul aria-label="Liked by" className="space-y-1">
				{items.map((item) => {
					const user = item.user as unknown as AuthorSummary;
					return (
						<li className="flex items-center gap-3 py-1.5" key={item.id}>
							<span className="relative shrink-0">
								<AuthorAvatar author={user} size="default" />
								<span className="absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full bg-rose-500 ring-2 ring-background">
									<HeartIcon
										aria-label="Liked"
										className="size-2.5 fill-white text-white"
									/>
								</span>
							</span>
							<div className="min-w-0 flex-1">
								<div className="flex items-center gap-1.5">
									<PlayerLink
										className="min-w-0 truncate font-semibold text-sm hover:underline"
										steamId={user.steamId}
									>
										{user.name}
									</PlayerLink>
									<PlayerRole marks steamId={user.steamId} />
								</div>
								<span className="text-muted-foreground text-xs">
									<TimeAgo date={item.at} />
								</span>
							</div>
							<FollowButton
								seed={{
									followedBy: item.followedBy,
									following: item.following,
								}}
								steamId={user.steamId}
							/>
						</li>
					);
				})}
			</ul>
			{activity.hasNextPage ? (
				<Button
					className="w-full"
					disabled={activity.isFetchingNextPage}
					onClick={() => activity.fetchNextPage()}
					variant="outline"
				>
					Show more
				</Button>
			) : null}
		</div>
	);
}

export function PostActivitySheet({
	post,
	open,
	onOpenChange,
}: {
	post: ActivityPost;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const mobile = useIsMobile();
	if (mobile) {
		return (
			<BottomSheet
				onOpenChange={onOpenChange}
				open={open}
				title="Post activity"
			>
				<SheetBody className="px-4 pb-4">
					{open ? <ActivityBody post={post} /> : null}
				</SheetBody>
			</BottomSheet>
		);
	}
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="max-h-[85dvh] max-w-md overflow-y-auto">
				<DialogHeader>
					<DialogTitle>Post activity</DialogTitle>
				</DialogHeader>
				{open ? <ActivityBody post={post} /> : null}
			</DialogContent>
		</Dialog>
	);
}
