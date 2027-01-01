"use client";

// The left side of the Insights page (#924): the overview, then the player's
// posts or replies with their numbers. A bottom drawer on a phone.
import {
	type InsightPost,
	type InsightPostKind,
	type InsightPostSort,
	POST_VIEWS_SINCE,
} from "@hype/contracts/profile-insights";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import {
	ChartColumnIcon,
	EyeIcon,
	HeartIcon,
	type LucideIcon,
	MessageCircleIcon,
	QuoteIcon,
	Repeat2Icon,
	Share2Icon,
} from "lucide-react";

import { useSearchText } from "@/components/admin/content/use-search-text";
import { FilterChips, SearchField } from "@/components/admin/kit/controls";
import { longDay } from "@/components/admin/overview/format";
import { Num } from "@/components/core/num";
import { QueryError } from "@/components/site/query-state";
import { RememberedReset } from "@/components/site/remembered-list";
import { TimeAgo } from "@/components/social/time-ago";

import { PickMenu } from "../pick-menu";
import {
	type InsightsState,
	openInsights,
	replaceInsights,
	useInsightPosts,
} from "./queries";

const KINDS: { label: string; value: InsightPostKind }[] = [
	{ label: "Posts", value: "posts" },
	{ label: "Replies", value: "replies" },
];
const SORT_LABEL: Record<InsightPostSort, string> = {
	latest: "Latest",
	views: "Most viewed",
};

type PostNumber =
	"comments" | "likes" | "quotes" | "reposts" | "shares" | "views";

/** A post's numbers in their order; the last two only once there are any. */
export const POST_NUMBERS: {
	icon: LucideIcon;
	key: PostNumber;
	label: string;
	optional?: boolean;
}[] = [
	{ icon: EyeIcon, key: "views", label: "Views" },
	{ icon: HeartIcon, key: "likes", label: "Likes" },
	{ icon: MessageCircleIcon, key: "comments", label: "Comments" },
	{ icon: Share2Icon, key: "shares", label: "Shares" },
	{ icon: Repeat2Icon, key: "reposts", label: "Reposts", optional: true },
	{ icon: QuoteIcon, key: "quotes", label: "Quotes", optional: true },
];

export const shownNumbers = (post: InsightPost) =>
	POST_NUMBERS.filter(({ key, optional }) => !optional || post[key] > 0);

const ROW =
	"w-full rounded-xl p-3 text-left outline-none transition-colors hover:bg-tint focus-visible:ring-2 focus-visible:ring-ring";
const PICKED = "bg-tint-strong hover:bg-tint-strong";

function PostRow({
	active,
	onOpen,
	post,
}: {
	active: boolean;
	onOpen: () => void;
	post: InsightPost;
}) {
	return (
		<button
			aria-current={active ? "true" : undefined}
			className={cn(ROW, "space-y-1.5", active && PICKED)}
			onClick={onOpen}
			type="button"
		>
			<span className="line-clamp-2 break-words text-sm">
				{post.text || "Photo post"}
			</span>
			<span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs">
				<TimeAgo date={post.createdAt} />
				{shownNumbers(post).map(({ icon: Icon, key, label }) => (
					<span
						className="inline-flex items-center gap-1 tabular-nums"
						key={key}
						title={label}
					>
						<Icon aria-hidden className="size-3.5" />
						<Num value={post[key]} />
						<span className="sr-only">{label}</span>
					</span>
				))}
			</span>
		</button>
	);
}

function emptyText({ kind, q }: Pick<InsightsState, "kind" | "q">): string {
	if (q) {
		return `Nothing found for "${q}".`;
	}
	return kind === "posts" ? "No posts yet." : "No replies yet.";
}

function Rows({
	onPick,
	state,
}: {
	onPick: (post: string | null) => void;
	state: InsightsState;
}) {
	const posts = useInsightPosts(state);
	const items = posts.data?.pages.flatMap((page) => page.items) ?? [];
	if (posts.isPending) {
		return (
			<div aria-busy className="space-y-2">
				<span className="sr-only">Loading posts</span>
				{[0, 1, 2, 3].map((i) => (
					<Skeleton className="h-16 rounded-xl" key={i} />
				))}
			</div>
		);
	}
	if (posts.isError && items.length === 0) {
		return (
			<QueryError
				className="rounded-xl bg-tint p-4"
				error={posts.error}
				onRetry={() => posts.refetch()}
				title="Couldn't load the posts"
			/>
		);
	}
	if (items.length === 0) {
		return (
			<p className="p-3 text-muted-foreground text-sm">{emptyText(state)}</p>
		);
	}
	return (
		<>
			<ul
				className={cn("space-y-0.5", posts.isPlaceholderData && "opacity-60")}
			>
				{items.map((post) => (
					<li key={post.id}>
						<PostRow
							active={state.post === post.id}
							onOpen={() => onPick(post.id)}
							post={post}
						/>
					</li>
				))}
			</ul>
			{posts.hasNextPage ? (
				<Button
					className="w-full"
					disabled={posts.isFetchingNextPage}
					onClick={() => posts.fetchNextPage()}
					variant="outline"
				>
					{posts.isFetchingNextPage ? "Loading" : "Show more"}
				</Button>
			) : null}
			<p className="px-3 text-muted-foreground text-xs">
				Post views are counted since {longDay(POST_VIEWS_SINCE)}.
			</p>
		</>
	);
}

export function InsightPostList({
	onPicked,
	state,
}: {
	/** After a post or the overview was opened (closes the drawer). */
	onPicked?: () => void;
	state: InsightsState;
}) {
	const [text, setText] = useSearchText(state.q, (q) => replaceInsights({ q }));
	const open = (post: string | null) => {
		if (post !== state.post) {
			openInsights(post);
		}
		onPicked?.();
	};
	return (
		<div className="space-y-2">
			<SearchField
				className="min-w-0"
				label="Search your posts and replies"
				onChange={setText}
				placeholder={state.kind === "posts" ? "Search posts" : "Search replies"}
				value={text}
			/>
			<button
				aria-current={state.post === null ? "true" : undefined}
				className={cn(
					ROW,
					"flex items-center gap-2 font-semibold text-sm",
					state.post === null && PICKED
				)}
				onClick={() => open(null)}
				type="button"
			>
				<ChartColumnIcon aria-hidden className="size-4" />
				Overview
			</button>
			<div className="flex flex-wrap items-center justify-between gap-x-2">
				<FilterChips
					label="Posts or replies"
					onChange={(kind) =>
						replaceInsights({ kind: kind === "posts" ? null : kind })
					}
					options={KINDS}
					value={state.kind}
				/>
				<PickMenu
					align="end"
					labels={SORT_LABEL}
					onChange={(sort) =>
						replaceInsights({ sort: sort === "latest" ? null : sort })
					}
					title="Sort"
					value={state.sort}
				/>
				<RememberedReset />
			</div>
			<Rows onPick={open} state={state} />
		</div>
	);
}
