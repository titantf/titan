"use client";

import { SheetBody, SheetFooter } from "@hype/ui/components/bottom-sheet";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import {
	ComposerReply,
	useComposer,
} from "@/components/composer/composer-context";
import { requestComposerReply } from "@/components/composer/composer-events";
import { replyCheck } from "@/components/composer/composer-state";
import { QueryView } from "@/components/site/query-state";
import { SignInRequired } from "@/components/site/sign-in-required";
import { useInvalidateMe, useMe } from "@/hooks/use-me";
import { scrollBehavior } from "@/lib/a11y";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { errorMessage } from "@/lib/error-message";
import { CommentBox, CommentBoxActions } from "./comment-box";
import {
	COMMENT_MAX_LENGTH,
	ReplyingTo,
	type ReplyTarget,
	SheetComposer,
} from "./comment-composer-parts";
import { CommentItem, type CommentsLayout } from "./comment-item";
import {
	type CommentThread,
	groupThreads,
	mentionOf,
	pendingComment,
	startReply,
	stopReply,
	viewerAuthor,
} from "./comment-threads";
import { errorToast, rewardToast } from "./feedback";
import { MarkdownEditor } from "./markdown-editor";
import { POST_COMMENTS_ID } from "./post-href";
import { SignInPrompt } from "./sign-in-prompt";
import { SAMPLE_FEED_COMMENTS } from "./social-samples";
import type { AuthorSummary, DailyReward, FeedComment } from "./types";

export const commentsKey = (postId: string) =>
	["social", "comments", postId] as const;

interface CommentsData {
	items: FeedComment[];
}

/** Left edge of a thread's replies: under the text of its comment. */
const REPLY_INDENT: Record<CommentsLayout, string> = {
	inline: "pl-9",
	page: "pl-15",
	sheet: "pl-14",
};

const moreReplies = (n: number) =>
	`View ${n} more ${n === 1 ? "reply" : "replies"}`;

interface CommentBody {
	content: string;
	replyTo?: string;
}

interface PostedComment {
	comment: FeedComment;
	reward: DailyReward | null;
}

/** A comment on its way: what to put back if the server refuses it. */
interface SentComment {
	draft: string;
	pendingId: string;
	reply: ReplyTarget | null;
}

/** Comment thread of a feed post with a composer (load_comments + post_comment). */
export function Comments({
	postId,
	postAuthor = null,
	onCountChange,
	layout = "inline",
}: {
	postId: string;
	/** Who wrote the post: their comments get a badge, their likes a mark. */
	postAuthor?: AuthorSummary | null;
	onCountChange?: (delta: number) => void;
	layout?: CommentsLayout;
}) {
	const queryClient = useQueryClient();
	const me = useMe();
	// On a post page the reply box lives in the floating composer.
	const floating = useComposer();
	const bar = layout === "page" ? floating : null;
	const invalidateMe = useInvalidateMe();
	const [draft, setDraft] = useState("");
	const draftNow = useRef(draft);
	draftNow.current = draft;
	const [editorKey, setEditorKey] = useState(0);
	const [focusComposer, setFocusComposer] = useState(false);
	const [reply, setReply] = useState<ReplyTarget | null>(null);
	/** Threads opened with "View N more replies". */
	const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
	/** The viewer's own new replies: they show even in a folded thread. */
	const [mine, setMine] = useState<ReadonlySet<string>>(() => new Set());
	// A link to a reply (#comment-<id>) opens its thread.
	const [linked, setLinked] = useState("");
	useEffect(() => setLinked(window.location.hash.slice(1)), []);
	const comments = useQuery({
		queryFn: () =>
			api.get<CommentsData>(`/api/social/posts/${postId}/comments`),
		queryKey: commentsKey(postId),
	});
	const setItems = (fn: (items: FeedComment[]) => FeedComment[]) =>
		queryClient.setQueryData<CommentsData>(commentsKey(postId), (old) => ({
			items: fn(old?.items ?? []),
		}));
	const restartEditor = (text: string, focus: boolean) => {
		// The editor takes its text once, so a new text starts it again.
		setDraft(text);
		setFocusComposer(focus);
		setEditorKey((k) => k + 1);
	};

	const attempt = useAttemptKey();
	const post = useMutation<
		PostedComment,
		Error,
		CommentBody,
		SentComment | undefined
	>({
		mutationFn: (body) =>
			api.post<PostedComment>(`/api/social/posts/${postId}/comments`, body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: (error, _body, sent) => {
			attempt.settle(error);
			if (sent) {
				setItems((prev) => prev.filter((c) => c.id !== sent.pendingId));
				onCountChange?.(-1);
				// The text comes back to the box, unless a new one was started.
				if (!draftNow.current) {
					setReply(sent.reply);
					restartEditor(sent.draft, false);
				}
			}
			if (bar) {
				bar.dispatch({
					error: errorMessage(error, "Couldn't post your comment."),
					type: "failed",
				});
				return;
			}
			errorToast(error, "An error occurred while adding your comment.");
		},
		// Shown at once, greyed until the server has it (like Instagram).
		onMutate: async (body): Promise<SentComment | undefined> => {
			const viewer = me.data;
			if (!viewer) {
				return undefined;
			}
			await queryClient.cancelQueries({ queryKey: commentsKey(postId) });
			const items = comments.data?.items ?? [];
			const target = reply?.comment;
			const pending = pendingComment({
				author: viewerAuthor(viewer, items),
				message: body.content,
				postId,
				replyTo: target ? (target.replyTo ?? target.id) : null,
			});
			setItems((prev) => [...prev, pending]);
			setMine((s) => new Set(s).add(pending.id));
			onCountChange?.(1);
			bar?.dispatch({ type: "submit" });
			const sent: SentComment = {
				draft: body.content,
				pendingId: pending.id,
				reply,
			};
			setReply(null);
			restartEditor("", false);
			window.requestAnimationFrame(() =>
				document
					.querySelector(`[data-comment-id="${pending.id}"]`)
					?.scrollIntoView({ behavior: scrollBehavior(), block: "nearest" })
			);
			return sent;
		},
		onSuccess: ({ comment, reward }, _body, sent) => {
			attempt.reset();
			setItems((prev) => {
				const rest = prev.filter(
					(c) => c.id !== sent?.pendingId && c.id !== comment.id
				);
				return [...rest, comment];
			});
			setMine((s) => new Set(s).add(comment.id));
			bar?.dispatch({ type: "sent" });
			rewardToast(reward);
			if (reward) {
				invalidateMe();
			}
		},
	});

	const page = layout === "page";
	const items = comments.data?.items ?? [];
	const viewerId = me.data?.user.id;

	const replyTo = (comment: FeedComment) => {
		// No mention of yourself on a reply to your own comment.
		const mention =
			comment.author.id === viewerId ? "" : mentionOf(comment.author);
		setReply({ comment, mention });
		restartEditor(startReply(draft, reply?.mention ?? "", mention), true);
		if (bar) {
			requestComposerReply();
		}
	};
	const cancelReply = () => {
		if (reply) {
			restartEditor(stopReply(draft, reply.mention), false);
		}
		setReply(null);
	};
	const editDraft = (value: string) => {
		setDraft(value);
		bar?.dispatch({ type: "edit" });
	};
	const send = () => {
		const content = draft.trim();
		if (bar) {
			const check = replyCheck(bar.state, draft, COMMENT_MAX_LENGTH);
			if (!check.ok) {
				bar.dispatch({ error: check.reason, type: "failed" });
				return;
			}
		}
		if (!content) {
			return;
		}
		post.mutate(reply ? { content, replyTo: reply.comment.id } : { content });
	};

	const box =
		layout === "sheet" ? (
			<SheetComposer
				autoFocus={focusComposer}
				draft={draft}
				editorKey={editorKey}
				onChange={editDraft}
				onSend={send}
				reply={reply}
			/>
		) : (
			<CommentBox compact={!page || bar !== null}>
				<MarkdownEditor
					actions={
						<CommentBoxActions
							canSend={Boolean(draft.trim())}
							hasDraft={draft.length > 0 || reply !== null}
							onCancel={() => {
								setReply(null);
								restartEditor("", false);
							}}
							onSend={send}
							pending={false}
						/>
					}
					autoFocus={focusComposer}
					key={editorKey}
					maxLength={COMMENT_MAX_LENGTH}
					minimal
					onChange={editDraft}
					placeholder={page ? "Add a comment…" : "Write a comment…"}
					rows={1}
					value={draft}
				/>
			</CommentBox>
		);
	const signIn = bar ? (
		<SignInRequired
			action="comment"
			description="Sign in with Steam to comment."
			variant="bar"
		/>
	) : (
		<SignInPrompt action="comment" />
	);
	const composer = me.data ? (
		<>
			{reply ? <ReplyingTo onCancel={cancelReply} target={reply} /> : null}
			{box}
		</>
	) : (
		signIn
	);

	const item = (c: FeedComment, nested: boolean) => (
		<CommentItem
			canReply={Boolean(me.data)}
			comment={c}
			key={c.id}
			layout={layout}
			nested={nested}
			onDeleted={() => {
				setItems((prev) => prev.filter((x) => x.id !== c.id));
				onCountChange?.(-1);
			}}
			onReply={replyTo}
			postAuthor={postAuthor}
			viewerIsPostAuthor={postAuthor !== null && viewerId === postAuthor.id}
		/>
	);

	const thread = ({ comment, replies }: CommentThread) => {
		const open =
			opened.has(comment.id) ||
			replies.some((r) => linked === `comment-${r.id}`);
		const shown = open ? replies : replies.filter((r) => mine.has(r.id));
		const hidden = replies.length - shown.length;
		const toggle = (next: boolean) =>
			setOpened((s) => {
				const copy = new Set(s);
				if (next) {
					copy.add(comment.id);
				} else {
					copy.delete(comment.id);
				}
				return copy;
			});
		return [
			item(comment, false),
			replies.length > 0 ? (
				<li className={REPLY_INDENT[layout]} key={`${comment.id}-replies`}>
					{shown.length > 0 ? (
						<ul aria-label={`Replies to ${comment.author.name}`}>
							{shown.map((r) => item(r, true))}
						</ul>
					) : null}
					{hidden > 0 || (open && replies.length > 0) ? (
						<button
							aria-expanded={open}
							className="flex min-h-11 items-center gap-3 font-semibold text-[13px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
							data-tap=""
							onClick={() => toggle(!open)}
							type="button"
						>
							<span aria-hidden="true" className="h-px w-6 bg-foreground/25" />
							{open ? "Hide replies" : moreReplies(hidden)}
						</button>
					) : null}
				</li>
			) : null,
		];
	};

	const list = (
		<QueryView
			data={comments.data?.items}
			empty={
				page || layout === "sheet" ? (
					<div className="flex flex-col items-center px-4 py-12 text-center">
						<p className="font-bold text-lg">No comments yet</p>
						<p className="mt-1 text-muted-foreground text-sm">
							Start the conversation.
						</p>
					</div>
				) : (
					<p className="py-1 text-muted-foreground text-xs">No comments yet.</p>
				)
			}
			error={comments.error}
			errorTitle="Couldn't load comments"
			isEmpty={(rows) => rows.length === 0}
			label="Loading comments"
			loading={comments.isPending}
			onRetry={() => comments.refetch()}
			sample={SAMPLE_FEED_COMMENTS}
		>
			{(rows) => (
				<ul
					className={cn(
						page ? "space-y-1" : "space-y-0.5",
						layout === "sheet" && "py-2"
					)}
				>
					{groupThreads(rows).flatMap(thread)}
				</ul>
			)}
		</QueryView>
	);

	if (layout === "sheet") {
		return (
			<>
				<SheetBody>{list}</SheetBody>
				<SheetFooter>{composer}</SheetFooter>
			</>
		);
	}

	if (page) {
		const pageComposer = bar ? (
			<ComposerReply>{composer}</ComposerReply>
		) : (
			composer
		);
		// Its own section under the post, like replies under a post on X:
		// a heading with the count, then the thread. The composer is the
		// floating one at the bottom of the page (or here, without one).
		return (
			<section
				aria-labelledby={`${POST_COMMENTS_ID}-title`}
				className="scroll-mt-24"
				id={POST_COMMENTS_ID}
			>
				<h2
					className="flex items-baseline gap-2 px-4 pb-3 font-bold text-lg"
					id={`${POST_COMMENTS_ID}-title`}
				>
					Comments
					{items.length > 0 ? (
						<span className="font-semibold text-muted-foreground text-sm tabular-nums">
							{items.length}
						</span>
					) : null}
				</h2>
				{pageComposer}
				<div className="mt-2">{list}</div>
			</section>
		);
	}

	return (
		<div className="space-y-2">
			{list}
			{composer}
		</div>
	);
}
