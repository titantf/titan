"use client";

import { plainPlayerName } from "@hype/contracts/colour-codes";
import { Button } from "@hype/ui/components/button";
import { useMutation } from "@tanstack/react-query";
import { ReplyIcon, XIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import {
	ComposerReply,
	useComposer,
} from "@/components/composer/composer-context";
import { replyPrompt } from "@/components/composer/composer-state";
import { SignInRequired } from "@/components/site/sign-in-required";
import { CommentBox, CommentBoxActions } from "@/components/social/comment-box";
import { liveDrafts } from "@/components/social/live-drafts";
import type { FeedComment } from "@/components/social/types";
import {
	useBoxDraft,
	useDraftWords,
	useOpenBar,
} from "@/components/social/use-box-draft";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useInvalidateMe } from "@/hooks/use-me";
import { announce, moveFocus, scrollBehavior } from "@/lib/a11y";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { errorMessage } from "@/lib/error-message";
import { toast } from "@/lib/toast";
import { ClosedNote } from "./closed-note";
import { commentsUrl } from "./comments-query";
import { MarkdownEditor } from "./markdown-editor";
import { addQuote, answeredAfter } from "./quote";
import { REPLY_INPUT_ID } from "./reply-input";
import { REPLY_MAX_LENGTH } from "./reply-source";
import { textProblem } from "./text-check";
import {
	type CommentItem,
	type CreateCommentResponse,
	rewardMessage,
} from "./types";

type Answered = Pick<FeedComment, "author" | "id">;

interface ComposerProps {
	/** A loaded reply of the thread, for a draft that answers one (#240). */
	findReply: (id: string) => Answered | undefined;
	/** The reply whose page this is: answered unless another one is picked. */
	focusId?: string | null;
	onCancelReply: () => void;
	onPosted: (comment: CommentItem) => void;
	/** `quoted` is in the box now. */
	onQuoted: () => void;
	/** A quote to put after what is written (#1233). */
	quoted: string | null;
	/** The reply being answered, picked with its Reply button. */
	replyTo: Answered | null;
	threadId: string;
}

/**
 * The reply box's draft (#240): it saves itself, and after a reload the text
 * is back in the box, as an answer to the same reply.
 */
function useReplyDraft({
	findReply,
	focusId = null,
	onCancelReply,
	onQuoted,
	quoted,
	replyTo,
	threadId,
}: ComposerProps) {
	const { session } = useBoxDraft(
		focusId ? `forum:${threadId}:${focusId}` : `forum:${threadId}`,
		"comment"
	);
	const words = useDraftWords(session);
	const picked = replyTo?.id ?? null;
	const before = useRef<string | null>(null);
	useEffect(() => {
		if (!session || before.current === picked) {
			return;
		}
		const drafted = session.words().replyTo;
		if (answeredAfter({ drafted, picked, quoted }) === picked) {
			before.current = picked;
			session.edit({ replyTo: picked });
		} else {
			// The quoted reply was not picked after all: its Reply button still can.
			onCancelReply();
		}
	}, [onCancelReply, picked, quoted, session]);
	useEffect(() => {
		if (session && quoted) {
			session.edit({ text: addQuote(session.words().text, quoted) });
			onQuoted();
		}
	}, [onQuoted, quoted, session]);
	const { replyTo: answeredId, text: content } = words;
	let answered: Answered | undefined;
	if (answeredId !== null) {
		answered =
			answeredId === picked && replyTo ? replyTo : findReply(answeredId);
	}
	return { answered, answeredId, content, session };
}

function Composer(props: ComposerProps) {
	const { threadId, focusId = null, onCancelReply, onPosted } = props;
	const { answered, answeredId, content, session } = useReplyDraft(props);
	const setContent = (text: string) => session?.edit({ text });
	// The reply it answers may be on a page that is not loaded.
	const answers = answered ? plainPlayerName(answered.author.name) : null;
	// In the page's floating composer, its errors show there, not as toasts.
	const bar = useComposer();
	useOpenBar(bar, session);
	const form = useFormErrors();
	const invalidateMe = useInvalidateMe();
	const attempt = useAttemptKey();
	// The bar folds back to its pill only with nothing in the box.
	const hasDraft = content.length > 0 || answeredId !== null;
	const barDispatch = bar?.dispatch;
	useEffect(() => {
		barDispatch?.({ has: hasDraft, type: "draft" });
	}, [barDispatch, hasDraft]);
	const post = useMutation({
		mutationFn: (body: { content: string; replyTo: string | null }) =>
			api.post<CreateCommentResponse>(commentsUrl(threadId), body, {
				idempotencyKey: attempt.keyFor({ body, threadId }),
			}),
		onError: (error, _body, sent) => {
			// Back in the box, unless a new one was started: then it is kept for
			// the next time.
			if (sent) {
				sent.sending(false);
				liveDrafts.putBack(sent);
			}
			if (bar) {
				bar.dispatch({ error: errorMessage(error), type: "failed" });
			} else {
				toast.error(errorMessage(error));
			}
		},
		// The box is empty at once, for the next reply.
		onMutate: () => {
			if (session) {
				session.sending(true);
				liveDrafts.fresh(session);
			}
			onCancelReply();
			bar?.dispatch({ type: "submit" });
			return session;
		},
		onSuccess: (r, _body, sent) => {
			attempt.reset();
			bar?.dispatch({ type: "sent" });
			sent?.posted().catch(() => undefined);
			onPosted(r.comment);
			const reward = rewardMessage(r.reward);
			if (reward) {
				toast.success(reward);
				invalidateMe();
			} else {
				announce("Reply posted.");
			}
			requestAnimationFrame(() =>
				document
					.querySelector(`#comment-${r.comment.id}`)
					?.scrollIntoView({ behavior: scrollBehavior(), block: "center" })
			);
			// The composer stays the focus target for a follow-up reply.
			moveFocus(`#${REPLY_INPUT_ID}`);
		},
	});
	// The Home composer's card, with the forum's own hotbar inside it.
	return (
		<CommentBox
			// In the bar: straight on its surface, as in Threads (#487).
			className={bar ? "bg-transparent" : undefined}
			compact={bar !== null}
			id="reply"
		>
			<form
				noValidate
				onSubmit={form.onSubmit(
					() => {
						// Ctrl+Enter gets here while the button is off.
						if (!post.isPending) {
							post.mutate({ content, replyTo: answeredId ?? focusId });
						}
					},
					() => ({
						[REPLY_INPUT_ID]: textProblem(
							content,
							REPLY_MAX_LENGTH,
							"Write a reply first."
						),
					})
				)}
			>
				{answeredId ? (
					<div className="flex items-center gap-1.5 pt-1 text-muted-foreground text-xs">
						<ReplyIcon className="size-3.5" />
						Replying to{" "}
						{answers ? (
							<span className="font-medium text-foreground">{answers}</span>
						) : (
							"an earlier reply"
						)}
						<Button
							aria-label="Cancel reply"
							className="max-md:size-10"
							onClick={() => {
								onCancelReply();
								session?.edit({ replyTo: null });
								moveFocus(`#${REPLY_INPUT_ID}`);
							}}
							size="icon-xs"
							type="button"
							variant="ghost"
						>
							<XIcon />
						</Button>
					</div>
				) : null}
				<MarkdownEditor
					actions={
						<CommentBoxActions
							canSend
							hasDraft={content.length > 0}
							label={post.isPending ? "Posting…" : "Post"}
							onCancel={() => {
								setContent("");
								form.clear(REPLY_INPUT_ID);
								// This button unmounts with the draft: back to the composer.
								moveFocus(`#${REPLY_INPUT_ID}`);
							}}
							pending={post.isPending}
							submit
						/>
					}
					aria-label={answers ? `Reply to ${answers}` : "Reply"}
					describedBy={form.invalid(REPLY_INPUT_ID)["aria-describedby"]}
					id={REPLY_INPUT_ID}
					invalid={form.invalid(REPLY_INPUT_ID)["aria-invalid"]}
					maxLength={REPLY_MAX_LENGTH}
					minimal
					onChange={(v) => {
						setContent(v);
						form.clear(REPLY_INPUT_ID);
						bar?.dispatch({ type: "edit" });
					}}
					placeholder={bar ? replyPrompt(bar.replyTo) : "Write a reply…"}
					value={content}
				/>
				{form.error(REPLY_INPUT_ID)}
			</form>
		</CommentBox>
	);
}

/**
 * Where a thread is answered: the reply box or the sign-in, in the page's
 * floating composer when it has one, or why it takes no replies.
 */
export function ReplyComposer({
	archived = false,
	canComment,
	locked,
	signedIn,
	...composer
}: ComposerProps & {
	/** Archived (#451): read-only, says so instead of the lock line. */
	archived?: boolean;
	canComment: boolean;
	locked: boolean;
	signedIn: boolean;
}) {
	const bar = useComposer();
	const inComposer = (node: ReactNode) =>
		bar ? <ComposerReply>{node}</ComposerReply> : node;
	return (
		<>
			{canComment ? inComposer(<Composer {...composer} />) : null}
			<ClosedNote archived={archived} locked={locked} />
			{signedIn || locked || archived
				? null
				: inComposer(
						<SignInRequired
							action="reply"
							description="Sign in with Steam to reply."
							variant="bar"
						/>
					)}
		</>
	);
}
