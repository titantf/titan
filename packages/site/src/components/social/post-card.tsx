"use client";

import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
	lazy,
	type ReactNode,
	type RefObject,
	useEffect,
	useRef,
	useState,
} from "react";
import { ActionsButton } from "@/components/core/actions-button";
import { preloadChunk, useOpenedOnce } from "@/components/core/lazy-dialog";
import { LazyMenu } from "@/components/core/lazy-menu";
import { SkeletonList } from "@/components/site/query-state";
import { AnnouncementBanner } from "./announcement";
import {
	type AnnouncementStyle,
	announcementStyle,
} from "./announcement-kinds";
import { dropPlace, placeUnder } from "./comment-place";
import { DoubleTapLike } from "./double-tap-like";
import { GuestbookLine } from "./guestbook-line";
import { HomePinnedLine, useShownPin } from "./home-pin";
import type { LikeControl } from "./like-button";
import { LinkCard } from "./link-card";
import { NewsClipping } from "./news/news-clipping";
import { goToPageComments } from "./page-comments";
import { PostBody } from "./photo-stack/post-body";
import { PostActionRow } from "./post-action-row";
import { useShownEdit } from "./post-edits";
import { PostAvatar, PostHeading, PostWhen } from "./post-head";
import { PostItems } from "./post-items";
import { FeedPostBody } from "./post-photos";
import { PostRow } from "./post-row";
import type { FeedPost } from "./types";
import { postCounts, useKnownCounts } from "./use-live-counts";

export { postHref } from "./post-href";

const POST_ACTIONS = "Post actions";

/*
 * The post's menu (with its confirm and report dialogs) and the comment
 * thread are chunks of their own: neither shows until it is opened.
 */
const loadMenu = () => import("./post-menu");
const PostMenu = lazy(() => loadMenu().then((m) => ({ default: m.PostMenu })));
const preloadMenu = preloadChunk(loadMenu);

/** Stands in for the comment thread while its chunk loads (as its own loading state). */
function CommentsLoading() {
	return (
		<div className="space-y-2 py-2">
			<SkeletonList className="h-10" count={2} />
		</div>
	);
}

const Comments = dynamic(() => import("./comments").then((m) => m.Comments), {
	loading: CommentsLoading,
	ssr: false,
});

const loadSheet = () => import("./comments-sheet");
const CommentsSheet = dynamic(() => loadSheet().then((m) => m.CommentsSheet), {
	ssr: false,
});
const preloadSheet = preloadChunk(loadSheet);

/* Only a guild post gets the guild's line (#741). */
const GuildPostStrip = dynamic(
	() => import("./guild-post-strip").then((m) => m.GuildPostStrip),
	{ loading: () => <div aria-hidden="true" className="-mb-2 h-9" /> }
);

/**
 * Phones and tablets (below `lg`) read comments in a bottom sheet, as the
 * Instagram and Threads apps do; desktops keep them open under the post.
 */
const PHONE = "(max-width: 1023.98px)";
const onPhone = () => window.matchMedia(PHONE).matches;

const DELETED_TEXT: Record<number, string> = {
	1: "The author has deleted this post.",
	2: "This post was deleted by an administrator.",
};

/** The shared action row (#800) under a post or an announcement. */
function PostActions({
	post,
	commentCount,
	commentsOpen,
	pageComments,
	onToggleComments,
	commentButton,
	likeControl,
}: {
	post: FeedPost;
	commentCount: number;
	commentsOpen: boolean;
	pageComments: boolean;
	onToggleComments: () => void;
	commentButton?: RefObject<HTMLButtonElement | null>;
	likeControl?: RefObject<LikeControl | null>;
}) {
	return (
		<PostActionRow
			className="mt-1"
			commentButton={commentButton}
			commentCount={commentCount}
			commentsOpen={pageComments ? undefined : commentsOpen}
			likeControl={likeControl}
			onComment={onToggleComments}
			onCommentPointerDown={pageComments ? undefined : preloadSheet}
			post={post}
		/>
	);
}

/** The comment thread opened inside the card. */
function InlineComments({
	post,
	onCountChange,
}: {
	post: FeedPost;
	onCountChange: (update: (n: number) => number) => void;
}) {
	return (
		<div className="mt-2">
			<Comments
				closed={post.kind === "patch"}
				onCountChange={(d) => onCountChange((n) => Math.max(0, n + d))}
				postAuthor={post.author}
				postId={post.id}
			/>
		</div>
	);
}

function PostCardMenu({
	post,
	onDeleted,
	onEdited,
	onPinned,
	onReported,
}: Pick<
	CardProps,
	"onDeleted" | "onEdited" | "onPinned" | "onReported" | "post"
>) {
	return (
		<LazyMenu
			popup={
				<PostMenu
					onDeleted={onDeleted}
					onEdited={onEdited}
					onPinned={onPinned}
					onReported={onReported}
					post={post}
				/>
			}
			preload={preloadMenu}
			trigger={<ActionsButton label={POST_ACTIONS} />}
		/>
	);
}

interface PostCardProps {
	className?: string;
	defaultCommentsOpen?: boolean;
	/** In the list of the guestbook it is written in: no line that says so. */
	inGuestbook?: boolean;
	onDeleted?: (id: string) => void;
	/** The viewer reported it (a guestbook folds it, #201). */
	onReported?: () => void;
	/**
	 * On the post's own page the comments are a section under the card: the
	 * button jumps there instead of opening them in the card. `count` is the
	 * section's live comment count. On the page of one of its comments
	 * (#1416) the section is that comment's: `onOpen` goes to the post's.
	 */
	pageComments?: { count: number; onOpen?: () => void };
	post: FeedPost;
	/** A list's own line over the card, under "Pinned" (a guild's tools). */
	strip?: ReactNode;
	/** An answer to it is right below: a thread line runs down to it. */
	threaded?: boolean;
}

/** What both card layouts get: these hear of an edit or a pin from the menu. */
type CardProps = Omit<PostCardProps, "inGuestbook" | "strip"> & {
	onEdited: (post: FeedPost) => void;
	onPinned: (pinned: boolean) => void;
};

/** What the card's menu needs of its props. */
const menuOf = (props: CardProps) => ({
	onDeleted: props.onDeleted,
	onEdited: props.onEdited,
	onPinned: props.onPinned,
	onReported: props.onReported,
	post: props.post,
});

/** Open state and count of a card's comments, shared by both card layouts. */
function usePostComments({
	post,
	defaultCommentsOpen = false,
	pageComments,
}: CardProps) {
	const [commentsOpen, setCommentsOpen] = useState(defaultCommentsOpen);
	const [sheetOpen, setSheetOpen] = useState(false);
	const [inlineCount, setCommentCount] = useState(post.commentCount);
	const [sentCount, setSentCount] = useState(post.commentCount);
	// Read again with another count (a comment made on the post's own page).
	if (sentCount !== post.commentCount) {
		setSentCount(post.commentCount);
		setCommentCount(post.commentCount);
	}
	// The action row's own number, for the sheet's heading (#1567).
	const live = useKnownCounts(postCounts(post));
	const commentButton = useRef<HTMLButtonElement>(null);
	const onPage = Boolean(pageComments);
	// Back from the page of a comment that was open here: open again (#1416).
	useEffect(() => {
		if (onPage || placeUnder(post.id) === null) {
			return;
		}
		if (onPhone()) {
			setSheetOpen(true);
		} else {
			setCommentsOpen(true);
		}
	}, [onPage, post.id]);
	const openSheet = (open: boolean) => {
		setSheetOpen(open);
		if (!open) {
			dropPlace(post.id);
		}
	};
	const toggleComments = () => {
		if (pageComments) {
			(pageComments.onOpen ?? goToPageComments)();
		} else if (onPhone() && !commentsOpen) {
			setSheetOpen(true);
		} else {
			setCommentsOpen(!commentsOpen);
			if (commentsOpen) {
				dropPlace(post.id);
			}
		}
	};
	return {
		commentButton,
		commentCount: live?.commentCount ?? pageComments?.count ?? inlineCount,
		commentsOpen,
		openSheet,
		setCommentCount,
		sheetOpen,
		toggleComments,
	};
}

type PostComments = ReturnType<typeof usePostComments>;

/** The phone's comment sheet, mounted the first time it opens. */
function PostCommentsSheet({
	post,
	comments,
}: {
	post: FeedPost;
	comments: PostComments;
}) {
	const mounted = useOpenedOnce(comments.sheetOpen);
	if (!mounted) {
		return null;
	}
	return (
		<CommentsSheet
			count={comments.commentCount}
			onCountChange={(d) => comments.setCommentCount((n) => Math.max(0, n + d))}
			onOpenChange={comments.openSheet}
			open={comments.sheetOpen}
			post={post}
			returnFocus={comments.commentButton}
		/>
	);
}

/**
 * A system post (safe, lottery, raid, patch...) as an announcement: its
 * themed banner, the items it is about, then the same likes, replies, time and
 * menu as a post.
 */
function AnnouncementCard(props: CardProps & { style: AnnouncementStyle }) {
	const { post, style, pageComments, className } = props;
	const comments = usePostComments(props);
	const { commentCount, commentsOpen, setCommentCount, toggleComments } =
		comments;
	return (
		<article
			className={cn("px-4 py-2.5", className)}
			data-announcement={style.tier}
			id={`post-${post.id}`}
		>
			<AnnouncementBanner post={post} style={style} />
			{post.event ? <PostItems event={post.event} /> : null}
			{post.html ? (
				<PostBody
					className="mt-2 px-1"
					html={post.html}
					textClassName="text-[15px]"
				/>
			) : null}
			<div className="flex items-center justify-between gap-2">
				<PostActions
					commentButton={comments.commentButton}
					commentCount={commentCount}
					commentsOpen={commentsOpen || comments.sheetOpen}
					onToggleComments={toggleComments}
					pageComments={Boolean(pageComments)}
					post={post}
				/>
				<div className="flex shrink-0 items-center gap-1 text-muted-foreground text-xs">
					<PostWhen post={post} />
					<PostCardMenu {...menuOf(props)} />
				</div>
			</div>
			{commentsOpen && !pageComments ? (
				<InlineComments onCountChange={setCommentCount} post={post} />
			) : null}
			<PostCommentsSheet comments={comments} post={post} />
		</article>
	);
}

/**
 * The lines over a card: "Pinned" for a staff pin, then the list's own strip.
 * On the post's own page and in its dialog no list brings one, so a post
 * pinned in its guild gets the guild's line here (#1575). A guestbook post
 * says whose guestbook it is in (#1552), but not in that guestbook.
 */
function CardLines({
	inGuestbook,
	onPage,
	post,
	strip,
}: {
	inGuestbook: boolean;
	onPage: boolean;
	post: FeedPost;
	strip: ReactNode;
}) {
	const visible = post.deleted === 0;
	return (
		<>
			{visible && post.homePinned ? <HomePinnedLine /> : null}
			{strip}
			{visible && onPage && post.guild?.pinned ? (
				<GuildPostStrip post={post} />
			) : null}
			{visible && post.guestbook && !inGuestbook ? (
				<GuestbookLine guestbook={post.guestbook} />
			) : null}
		</>
	);
}

/** One activity-feed card: user post or system event, and the lines over it. */
export function PostCard({
	inGuestbook = false,
	strip,
	...props
}: PostCardProps) {
	const edit = useShownEdit(props.post);
	const { onPinned, post } = useShownPin(edit.post);
	const style = post.news ? null : announcementStyle(post);
	const card = { ...props, onEdited: edit.onEdited, onPinned, post };
	return (
		<>
			<CardLines
				inGuestbook={inGuestbook}
				onPage={Boolean(props.pageComments)}
				post={post}
				strip={strip}
			/>
			{style && post.deleted === 0 ? (
				<AnnouncementCard {...card} style={style} />
			) : (
				<PlainPostCard {...card} />
			)}
		</>
	);
}

/** A player's post, a news bot clipping or a deleted system post. */
function PlainPostCard(props: CardProps) {
	const { post, pageComments, className, threaded } = props;
	const comments = usePostComments(props);
	const { commentCount, commentsOpen, setCommentCount, toggleComments } =
		comments;
	const likeControl = useRef<LikeControl | null>(null);
	const { author, event, deleted } = post;
	const visible = deleted === 0;
	return (
		<article
			className={cn(
				"rounded-2xl transition-colors hover:bg-muted/50",
				className
			)}
			id={`post-${post.id}`}
		>
			<PostRow
				avatar={<PostAvatar post={post} />}
				className="px-4 py-4"
				heading={<PostHeading post={post} />}
				// Across the gap to a comment under it (ROW_LOOK.page).
				lineClassName={threaded ? "-mb-5.5" : undefined}
				menu={<PostCardMenu {...menuOf(props)} />}
				// Events keep their one line.
				stacked={event ? null : author}
				when={<PostWhen post={post} />}
			>
				{event?.subtitle ? (
					<p className="mt-0.5 text-[15px] text-muted-foreground leading-snug">
						{event.subtitle}
					</p>
				) : null}
				{DELETED_TEXT[deleted] ? (
					<p className="mt-1 text-muted-foreground text-sm italic">
						{DELETED_TEXT[deleted]}
					</p>
				) : null}
				{visible ? (
					<DoubleTapLike onLike={() => likeControl.current?.like()}>
						<FeedPostBody photos post={post} />
					</DoubleTapLike>
				) : (
					<FeedPostBody photos={false} post={post} />
				)}
				{visible && post.linkCard ? (
					<LinkCard className="mt-2" url={post.linkCard} />
				) : null}
				{post.news && visible ? (
					<NewsClipping
						className="mt-2"
						id={`post-${post.id}`}
						item={post.news}
					/>
				) : null}
				{event?.banner ? (
					<Link
						aria-hidden="true"
						className="mt-3 block overflow-hidden rounded-2xl"
						href={event.href as Route}
						tabIndex={-1}
					>
						<div
							className="aspect-[16/7] bg-center bg-cover"
							style={{
								backgroundImage: `url(${JSON.stringify(event.banner)})`,
							}}
						/>
					</Link>
				) : null}
				{visible ? (
					<PostActions
						commentButton={comments.commentButton}
						commentCount={commentCount}
						commentsOpen={commentsOpen || comments.sheetOpen}
						likeControl={likeControl}
						onToggleComments={toggleComments}
						pageComments={Boolean(pageComments)}
						post={post}
					/>
				) : null}
				{commentsOpen && visible && !pageComments ? (
					<InlineComments onCountChange={setCommentCount} post={post} />
				) : null}
				{visible ? <PostCommentsSheet comments={comments} post={post} /> : null}
			</PostRow>
		</article>
	);
}
