"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useComposer } from "@/components/composer/composer-context";
import { requestComposerReply } from "@/components/composer/composer-events";
import { replyCheck } from "@/components/composer/composer-state";
import { QueryView } from "@/components/site/query-state";
import { SignInRequired } from "@/components/site/sign-in-required";
import { useInvalidateMe, useMe } from "@/hooks/use-me";
import { usePictureAttachments } from "@/hooks/use-picture-attachments";
import { scrollBehavior } from "@/lib/a11y";
import { api, outcomeUncertain } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { errorMessage } from "@/lib/error-message";
import { type AttachedPicture, withPictures } from "@/lib/picture-attachments";
import type { DraftSession } from "@/lib/post-draft-session";
import { CommentComposerCard } from "./comment-composer";
import {
	boxPlaceholder,
	holdsDraft,
	ReplyingTo,
	type ReplyTarget,
	SheetComposer,
	useBarDraft,
} from "./comment-composer-parts";
import { CommentItem } from "./comment-item";
import type { CommentsLayout } from "./comment-layout";
import { CommentThreads } from "./comment-list";
import { keepPlace } from "./comment-place";
import {
	type CommentsData,
	commentsPath,
	commentsQuery,
	isListDue,
	loadOlder,
	readDueList,
	readListsAgain,
} from "./comment-query";
import { COMMENT_MAX_LENGTH, SOCIAL_COMMENTS } from "./comment-source";
import {
	type CommentThread,
	countReplies,
	groupThreads,
	mentionOf,
	pendingComment,
	startReply,
	stopReply,
	viewerAuthor,
} from "./comment-threads";
import { CommentsFrame, NoComments, OlderComments } from "./comments-frame";
import { errorToast, rewardToast } from "./feedback";
import { liveDrafts } from "./live-drafts";
import { GatedComposer, gatePlace, heldNotice, replyGate } from "./reply-gate";
import { SignInPrompt } from "./sign-in-prompt";
import { SAMPLE_FEED_COMMENTS } from "./social-samples";
import type { AuthorSummary, DailyReward, FeedComment } from "./types";
import { useBoxDraft, useDraftWords, useOpenBar } from "./use-box-draft";
import { useLinkedComment } from "./use-linked-comment";
import { countOwnComment, readCountsAgain } from "./use-live-counts";

/** The "Couldn't load comments" frame ends where the rows do in the phone's sheet. */
const SHEET_ERROR_FRAME = "mx-4 w-auto border border-dashed";
/** On a page: in line with the heading and the comment box above it. */
const PAGE_ERROR_FRAME = `${SHEET_ERROR_FRAME} mt-3`;
const ERROR_FRAMES: Record<CommentsLayout, string | undefined> = {
	inline: undefined,
	page: PAGE_ERROR_FRAME,
	sheet: SHEET_ERROR_FRAME,
};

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
	/** The list was not there yet, or being read: it is read afterwards. */
	listDue: boolean;
	pendingId: string;
	pictures: readonly AttachedPicture[];
	reply: ReplyTarget | null;
	session: DraftSession | null;
}

/** Whom the draft answers, once the comment is there. */
function replyTargetOf(
	id: string | null,
	items: readonly FeedComment[],
	viewerId: string | undefined
): ReplyTarget | null {
	const comment = id === null ? undefined : items.find((c) => c.id === id);
	if (!comment) {
		return null;
	}
	return {
		comment,
		// No mention of yourself on a reply to your own comment.
		mention: comment.author.id === viewerId ? "" : mentionOf(comment.author),
	};
}

/**
 * The comments of a post, or the replies of one comment on its own page
 * (`focus`), with a composer. What is written in it is kept (#240) and is
 * back in the box after a reload, as an answer to the same comment.
 */
export function Comments({
	postId,
	postAuthor = null,
	onCountChange,
	layout = "inline",
	arrange = groupThreads,
	closed = false,
	count = SAMPLE_FEED_COMMENTS.length,
	focus,
}: {
	/** Threads in the order shown (a post page's sort and filter, #790). */
	arrange?: (rows: FeedComment[]) => CommentThread[];
	/** Nobody may comment any more: said at once, before the rules load. */
	closed?: boolean;
	/** How many there are, if known: as many rows while they load (#1221). */
	count?: number;
	/** The comment whose page this is: only what is below it. */
	focus?: FeedComment;
	/** The post, or the thread of a page that is no post (`pageThread`). */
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
	const { key: draftKey, session } = useBoxDraft(
		focus ? `comments:${postId}:${focus.id}` : `comments:${postId}`,
		"comment"
	);
	const { replyTo: replyId, text: draft } = useDraftWords(session);
	const pictures = usePictureAttachments(undefined, session?.pictures);
	const [restarts, setRestarts] = useState(0);
	const editorKey = `${draftKey}:${restarts}`;
	const [focusComposer, setFocusComposer] = useState(false);
	/** The viewer's own new replies: they show however deep they are. */
	const [mine, setMine] = useState<ReadonlySet<string>>(() => new Set());
	const query = commentsQuery(postId, focus?.id);
	const comments = useQuery(query);
	const items = comments.data?.items ?? [];
	const viewerId = me.data?.user.id;
	const reply = replyTargetOf(replyId, items, viewerId);
	const listId = focus?.id ?? postId;
	const older = useMutation({
		mutationFn: (until: string | null) =>
			loadOlder(queryClient, postId, focus?.id, until),
		onError: (error) => errorToast(error, "Couldn't load older comments."),
	});
	const partial = Boolean(comments.data?.nextCursor);
	const { linked, marked } = useLinkedComment(
		listId,
		layout,
		comments.data?.items,
		async (id) => {
			await comments.refetch({ cancelRefetch: false });
			older.mutate(id);
		}
	);
	const setItems = (fn: (items: FeedComment[]) => FeedComment[]) =>
		queryClient.setQueryData<CommentsData>(query.queryKey, (old) => ({
			...old,
			items: fn(old?.items ?? []),
		}));
	const restartEditor = (
		text: string,
		answers: string | null,
		focusBox: boolean
	) => {
		session?.edit({ replyTo: answers, text });
		// A new editor takes the focus, or gives it back.
		setFocusComposer(focusBox);
		setRestarts((k) => k + 1);
	};

	const attempt = useAttemptKey();
	const post = useMutation<
		PostedComment,
		Error,
		CommentBody,
		SentComment | undefined
	>({
		mutationFn: (body) =>
			api.post<PostedComment>(commentsPath(postId), body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: (error, _body, sent) => {
			attempt.settle(error);
			if (sent) {
				setItems((prev) => prev.filter((c) => c.id !== sent.pendingId));
				onCountChange?.(-1);
				// The text comes back to the box, unless a new one was started:
				// then it is kept for the next time.
				if (sent.session) {
					sent.session.pictures.failed(sent.pictures, outcomeUncertain(error));
					sent.session.sending(false);
					liveDrafts.putBack(sent.session);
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
			// The box is empty at once, for the next comment.
			session?.sending(true);
			const gone = session?.pictures.send() ?? [];
			setFocusComposer(false);
			if (session) {
				liveDrafts.fresh(session);
			}
			const listDue = isListDue(queryClient, query.queryKey);
			await queryClient.cancelQueries({ queryKey: query.queryKey });
			const target = reply?.comment ?? focus;
			const pending = pendingComment({
				author: viewerAuthor(viewer, items),
				inReplyTo: target?.id,
				message: body.content,
				postId,
				replyTo: target ? (target.replyTo ?? target.id) : null,
			});
			setItems((prev) => [...prev, pending]);
			setMine((s) => new Set(s).add(pending.id));
			countOwnComment(queryClient, [postId, target?.id]);
			onCountChange?.(1);
			bar?.dispatch({ type: "submit" });
			window.requestAnimationFrame(() =>
				document
					.querySelector(`[data-comment-id="${pending.id}"]`)
					?.scrollIntoView({ behavior: scrollBehavior(), block: "nearest" })
			);
			return {
				listDue,
				pendingId: pending.id,
				pictures: gone,
				reply,
				session,
			};
		},
		onSuccess: ({ comment, reward }, _body, sent) => {
			attempt.reset();
			sent?.session?.posted().catch(() => undefined);
			sent?.session?.pictures.posted(sent.pictures);
			setItems((prev) => {
				const rest = prev.filter(
					(c) => c.id !== sent?.pendingId && c.id !== comment.id
				);
				return [...rest, comment];
			});
			readListsAgain(queryClient, postId);
			setMine((s) => new Set(s).add(comment.id));
			bar?.dispatch({ type: "sent" });
			heldNotice(comment, onCountChange);
			rewardToast(reward);
			if (reward) {
				invalidateMe();
			}
		},
		onSettled: (_data, _error, _body, sent) => {
			if (sent?.listDue) {
				readDueList(queryClient, query.queryKey);
			}
			return readCountsAgain(queryClient, [
				postId,
				(sent?.reply?.comment ?? focus)?.id,
			]);
		},
	});

	const page = layout === "page";
	const gate = replyGate(comments.data?.rules, Boolean(me.data), closed);
	const hasDraft = holdsDraft(draft, pictures.has, reply);
	useBarDraft(bar, hasDraft);
	useOpenBar(bar, session);

	const replyTo = (comment: FeedComment) => {
		const mention = replyTargetOf(comment.id, [comment], viewerId)?.mention;
		restartEditor(
			startReply(draft, reply?.mention ?? "", mention ?? ""),
			comment.id,
			true
		);
		if (bar) {
			requestComposerReply();
		}
	};
	const cancelReply = () => {
		if (reply) {
			restartEditor(stopReply(draft, reply.mention), null, false);
		}
	};
	const editDraft = (value: string) => {
		session?.edit({ text: value });
		bar?.dispatch({ type: "edit" });
	};
	const send = () => {
		const content = withPictures(draft, pictures.urls);
		if (bar) {
			const check = replyCheck(bar.state, content, COMMENT_MAX_LENGTH);
			if (!check.ok) {
				bar.dispatch({ error: check.reason, type: "failed" });
				return;
			}
		}
		// Whom it answers is not known before the comments are there.
		const waits = replyId !== null && comments.isPending;
		if (!(session && content && pictures.ready) || waits) {
			return;
		}
		const target = reply?.comment ?? focus;
		post.mutate(target ? { content, replyTo: target.id } : { content });
	};

	const box =
		layout === "sheet" ? (
			<SheetComposer
				autoFocus={focusComposer}
				draft={draft}
				editorKey={editorKey}
				onChange={editDraft}
				onSend={send}
				pictures={pictures}
				reply={reply}
			/>
		) : (
			<CommentComposerCard
				autoFocus={focusComposer}
				// In the bar: straight on its surface, as in Threads (#487).
				className={bar ? "bg-transparent" : undefined}
				compact={!page || bar !== null}
				draft={draft}
				editorKey={editorKey}
				hasDraft={hasDraft}
				onCancel={() => {
					pictures.store.clear();
					restartEditor("", null, false);
				}}
				onChange={editDraft}
				onSend={send}
				pictures={pictures}
				placeholder={boxPlaceholder(
					layout,
					bar !== null,
					focus?.author ?? postAuthor
				)}
			/>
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
	// Closed: signed out too, and in line with the page's heading.
	const place = gatePlace(gate, layout, Boolean(me.data), bar !== null);
	const composer = place.shown ? (
		<GatedComposer gate={gate} sheet={place.padded}>
			{reply ? <ReplyingTo onCancel={cancelReply} target={reply} /> : null}
			{box}
		</GatedComposer>
	) : (
		signIn
	);

	const keep = (c: FeedComment) =>
		keepPlace({ commentId: c.id, postId: listId });
	const counts = countReplies(items);
	// With older ones still to load, the server knows of more than are here.
	const repliesTo = (c: FeedComment) =>
		Math.max(counts.get(c.id) ?? 0, partial ? (c.commentCount ?? 0) : 0);
	const row = (c: FeedComment, threaded: boolean) => (
		<CommentItem
			canReply={gate.canReply}
			comment={{ ...c, commentCount: repliesTo(c) }}
			key={c.id}
			layout={layout}
			marked={marked === `comment-${c.id}`}
			onApproved={(approved) => {
				setItems((prev) => [...prev.filter((x) => x.id !== c.id), approved]);
				readListsAgain(queryClient, postId);
				readCountsAgain(queryClient, [postId, c.inReplyTo ?? c.replyTo]);
				onCountChange?.(1);
			}}
			onDeleted={() => {
				setItems((prev) => prev.filter((x) => x.id !== c.id));
				readListsAgain(queryClient, postId);
				readCountsAgain(queryClient, [postId, c.inReplyTo ?? c.replyTo]);
				// A held reply was never on the count.
				onCountChange?.(c.awaitingApproval ? 0 : -1);
			}}
			onEdited={(edited) => {
				setItems((prev) =>
					prev.map((x) => (x.id === c.id ? { ...x, ...edited } : x))
				);
				readListsAgain(queryClient, postId);
			}}
			onOpen={keep}
			onReply={replyTo}
			postAuthor={postAuthor}
			reviewsReplies={gate.reviews}
			threaded={threaded}
			viewerIsPostAuthor={postAuthor !== null && viewerId === postAuthor.id}
		/>
	);

	const list = (
		<QueryView
			data={comments.data?.items}
			empty={<NoComments layout={layout} />}
			error={comments.error}
			errorClassName={ERROR_FRAMES[layout]}
			errorTitle="Couldn't load comments"
			isEmpty={(rows) => rows.length === 0}
			label="Loading comments"
			loading={comments.isPending}
			onRetry={() => comments.refetch()}
			sample={SAMPLE_FEED_COMMENTS.slice(0, count)}
		>
			{(rows) => (
				<>
					{partial ? (
						<OlderComments
							loading={older.isPending}
							onLoad={() => older.mutate(null)}
						/>
					) : null}
					<CommentThreads
						authorId={postAuthor?.id}
						layout={layout}
						linked={linked}
						mine={mine}
						onOpen={keep}
						row={row}
						source={SOCIAL_COMMENTS}
						threads={arrange(rows)}
					/>
				</>
			)}
		</QueryView>
	);

	// Nothing to wait for: no skeleton between the heading and the box.
	const none = comments.isPending && count === 0;
	return (
		<CommentsFrame
			composer={composer}
			floats={place.floats}
			layout={layout}
			list={none ? null : list}
			more={partial}
			shownCount={items.filter((c) => !c.awaitingApproval).length}
			title={focus ? "Replies" : "Comments"}
		/>
	);
}
