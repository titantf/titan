"use client";

import { plainPlayerName } from "@hype/contracts/colour-codes";
import type { OwnReaction } from "@hype/contracts/reaction-state";
import { cn } from "@hype/ui/lib/utils";
import { ReplyIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { lazy, type MouseEvent, type ReactNode, useRef, useState } from "react";
import type { MenuAction } from "@/components/core/action-menu";
import { preloadChunk } from "@/components/core/lazy-dialog";
import { LazyMenu } from "@/components/core/lazy-menu";
import { PlayerLink } from "@/components/social/profile-hover";
import { useReportedFold } from "@/components/support/reported-fold";
import { TAP_LINE_DOWN } from "@/lib/tap-area";
import { AuthorAvatar, AuthorLine } from "./author";
import type { ShowLevel } from "./author-level";
import { AnswerBadge, AuthorLiked, CommentAuthorTag } from "./author-marks";
import { useCommentGestures } from "./comment-gestures";
import { type CommentsLayout, ROW_LOOK } from "./comment-layout";
import { CommentMenuButton } from "./comment-menu-button";
import { FoldedRow, PendingRow } from "./comment-rows";
import { type CommentSource, SOCIAL_COMMENTS } from "./comment-source";
import { isPendingComment } from "./comment-threads";
import { EditedLabel } from "./edit-history";
import { HeldComment } from "./held-comment";
import { ActionRow } from "./post-action-row";
import { PostRow } from "./post-row";
import { isRowTap } from "./row-tap";
import { TimeAgo } from "./time-ago";
import type { AuthorSummary, FeedComment } from "./types";

const loadMenu = () => import("./comment-menu");
const CommentMenu = lazy(() =>
	loadMenu().then((m) => ({ default: m.CommentMenu }))
);
const preloadMenu = preloadChunk(loadMenu);

/**
 * The round reply mark that shows behind a comment as it slides right; it
 * fills in once letting go would answer.
 */
function SwipeHint({ offset, armed }: { offset: number; armed: boolean }) {
	if (offset <= 0) {
		return null;
	}
	return (
		<span
			aria-hidden="true"
			className={cn(
				"absolute top-1/2 left-1 flex size-8 -translate-y-1/2 items-center justify-center rounded-full transition-colors duration-150",
				armed ? "bg-foreground text-background" : "bg-muted text-foreground/60"
			)}
			style={{ opacity: Math.min(1, offset / 40) }}
		>
			<ReplyIcon className="size-4" />
		</span>
	);
}

/** A post's action row for a comment, with the post author's own like. */
function CommentActions({
	comment,
	onReact,
	postAuthor,
	viewerIsPostAuthor,
	canReply,
	likesClosed,
	onReply,
	source,
}: Pick<CommentItemProps, "likesClosed" | "onReact"> & {
	comment: FeedComment;
	postAuthor: AuthorSummary | null;
	viewerIsPostAuthor: boolean;
	canReply: boolean;
	onReply: (comment: FeedComment) => void;
	source: CommentSource;
}) {
	// The author's own like shows on their photo at once, not after a reload.
	const said = comment.likedByPostAuthor;
	const [loaded] = useState(said);
	const [sent, setSent] = useState(said);
	const [authorLiked, setAuthorLiked] = useState(said);
	if (sent !== said) {
		setSent(said);
		setAuthorLiked(said);
	}
	const asPostAuthor = viewerIsPostAuthor && !comment.byPostAuthor;
	const name = plainPlayerName(comment.author.name);
	const social = source === SOCIAL_COMMENTS;
	return (
		<div data-comment-actions="">
			<ActionRow
				count={comment.commentCount ?? 0}
				countLabel={() => "Reply"}
				label={(replies) =>
					replies > 0
						? `Reply to ${name}, ${replies} ${replies === 1 ? "reply" : "replies"}`
						: `Reply to ${name}`
				}
				like={{
					asPostAuthor,
					count: comment.likeCount,
					disabled: likesClosed,
					endpoint: `${source.address(comment.id)}/like`,
					id: comment.id,
					liked: comment.liked,
					onLikedChange: asPostAuthor ? setAuthorLiked : undefined,
				}}
				// A forum reply keeps the numbers it was loaded with.
				live={social ? { id: comment.id, unnamed: true } : undefined}
				onComment={canReply ? () => onReply(comment) : undefined}
				reactions={{
					address: social ? source.address(comment.id) : undefined,
					allow: !social || Boolean(comment.allowReactions),
					groups: comment.reactions,
					label: `React to ${name}`,
					onReact,
				}}
			>
				{postAuthor && authorLiked ? (
					<AuthorLiked author={postAuthor} className="ml-1" fresh={!loaded} />
				) : null}
			</ActionRow>
		</div>
	);
}

export interface CommentItemProps {
	/** The reply marked as its forum thread's answer (#1238). */
	answer?: boolean;
	canReply: boolean;
	comment: FeedComment;
	layout: CommentsLayout;
	/** Its thread is archived: the likes stay as they are. */
	likesClosed?: boolean;
	/** The comment whose own page this is: it is not a link to itself. */
	main?: boolean;
	/** The link that was opened points at it. */
	marked?: boolean;
	/** The first rows of its menu, before the ones every comment has. */
	moreActions?: () => MenuAction[];
	/** A held reply came in: the real comment to show in its place (#788). */
	onApproved?: (comment: FeedComment) => void;
	onDeleted: () => void;
	/** Its author changed the text (#908): the comment as it is now. */
	onEdited?: (comment: FeedComment) => void;
	/** Its own page is about to open. */
	onOpen?: (comment: FeedComment) => void;
	/**
	 * Saves a reaction on a forum reply (#1235); without it they are read-only.
	 * A post's comment saves its own.
	 */
	onReact?: (reaction: OwnReaction) => void;
	onReply: (comment: FeedComment) => void;
	/** Who wrote the post (null: a news or system post). */
	postAuthor: AuthorSummary | null;
	/** The viewer wrote the post and approves its held replies (#788). */
	reviewsReplies?: boolean;
	/** "read": forum authors come without a level. */
	showLevel?: ShowLevel;
	source?: CommentSource;
	/** An answer to it is right below: a thread line runs down to it. */
	threaded?: boolean;
	viewerIsPostAuthor: boolean;
}

/**
 * A comment, at any depth, or a forum reply: a post's layout, actions and
 * menu. Or a reply held for the author's approval (#788).
 */
export function CommentItem(props: CommentItemProps) {
	const { comment } = props;
	if (comment.awaitingApproval) {
		return <HeldComment {...props} />;
	}
	return isPendingComment(comment) ? (
		<PendingRow
			comment={comment}
			layout={props.layout}
			showLevel={props.showLevel}
		/>
	) : (
		<PostedComment {...props} />
	);
}

/** When it was written, linking to its page, and whether it was edited. */
function CommentWhen({
	comment,
	main,
	onOpen,
	source,
}: {
	comment: FeedComment;
	main: boolean;
	onOpen: () => void;
	source: CommentSource;
}): ReactNode {
	const time = (
		<TimeAgo className="shrink-0 whitespace-nowrap" date={comment.createdAt} />
	);
	return (
		<>
			{main ? (
				time
			) : (
				<Link
					className={cn("hover:underline", TAP_LINE_DOWN)}
					href={source.href(comment.id)}
					onClick={onOpen}
				>
					{time}
				</Link>
			)}
			{comment.editedAt ? (
				<span className="whitespace-nowrap">
					·{" "}
					<EditedLabel
						date={comment.editedAt}
						id={comment.id}
						type={source.edits}
					/>
				</span>
			) : null}
		</>
	);
}

function PostedComment({
	answer = false,
	comment,
	layout,
	likesClosed = false,
	main = false,
	marked = false,
	moreActions,
	postAuthor,
	viewerIsPostAuthor,
	canReply,
	onReply,
	onDeleted,
	onEdited,
	onOpen,
	onReact,
	showLevel = true,
	source = SOCIAL_COMMENTS,
	threaded = false,
}: CommentItemProps) {
	const router = useRouter();
	const row = useRef<HTMLLIElement>(null);
	const gestures = useCommentGestures({
		canSwipe: canReply,
		onLongPress: () =>
			row.current
				?.querySelector<HTMLButtonElement>("[data-comment-menu]")
				?.click(),
		onSwipe: () => onReply(comment),
	});
	const fold = useReportedFold(comment.fold);
	const look = ROW_LOOK[layout];
	const { steamId } = comment.author;
	const picture = <AuthorAvatar author={comment.author} {...look.avatar} />;
	const avatar = steamId ? (
		<PlayerLink
			aria-label={plainPlayerName(comment.author.name)}
			steamId={steamId}
		>
			{picture}
		</PlayerLink>
	) : (
		picture
	);
	// Reported (#201): a fold row until "Show anyway"; its replies still show.
	if (fold.folded && fold.reason) {
		return (
			<FoldedRow
				avatar={avatar}
				id={comment.id}
				layout={layout}
				onShow={fold.show}
				reason={fold.reason}
				threaded={threaded}
			/>
		);
	}
	const opening = () => onOpen?.(comment);
	const openPage = (e: MouseEvent<HTMLElement>) => {
		if (isRowTap(e)) {
			opening();
			router.push(source.href(comment.id));
		}
	};
	return (
		// biome-ignore lint/a11y/useKeyWithClickEvents: the time is a link to the same page
		// biome-ignore lint/a11y/noNoninteractiveElementInteractions: a tap on the row is a shortcut to that link
		<li
			className={cn(
				"relative touch-pan-y scroll-mt-24 rounded-2xl transition-colors",
				look.padding,
				!main && "cursor-pointer",
				!main && layout === "page" && "hover:bg-muted/50",
				marked && "bg-brand/10"
			)}
			data-comment=""
			data-comment-id={comment.id}
			data-main-comment={main ? "" : undefined}
			id={`comment-${comment.id}`}
			onClick={main ? undefined : openPage}
			ref={row}
			{...gestures.handlers}
		>
			<SwipeHint armed={gestures.armed} offset={gestures.offset} />
			<div
				className={cn(
					gestures.offset === 0 &&
						"transition-transform duration-200 ease-out motion-reduce:transition-none"
				)}
				style={
					gestures.offset > 0
						? { transform: `translateX(${gestures.offset}px)` }
						: undefined
				}
			>
				<PostRow
					avatar={avatar}
					heading={
						<span className="flex min-w-0 items-center gap-1.5">
							<AuthorLine
								author={comment.author}
								showLevel={showLevel}
								stacked
							/>
							<CommentAuthorTag comment={comment} />
							{answer ? <AnswerBadge /> : null}
						</span>
					}
					lineClassName={threaded ? look.line : undefined}
					menu={
						<LazyMenu
							popup={
								<CommentMenu
									comment={comment}
									moreActions={moreActions}
									onDeleted={onDeleted}
									onEdited={onEdited}
									onHide={fold.canHide ? fold.hide : undefined}
									onReported={fold.reported}
									source={source}
								/>
							}
							preload={preloadMenu}
							trigger={<CommentMenuButton />}
						/>
					}
					showLevel={showLevel}
					stacked={comment.author}
					when={
						<CommentWhen
							comment={comment}
							main={main}
							onOpen={opening}
							source={source}
						/>
					}
				>
					<source.Body
						className="mt-0.5"
						html={comment.html}
						textClassName={layout === "page" ? "text-[15px]" : undefined}
					/>
					<CommentActions
						canReply={canReply}
						comment={comment}
						likesClosed={likesClosed}
						onReact={onReact}
						onReply={onReply}
						postAuthor={postAuthor}
						source={source}
						viewerIsPostAuthor={viewerIsPostAuthor}
					/>
				</PostRow>
			</div>
		</li>
	);
}
