"use client";

import { plainPlayerName } from "@hype/contracts/colour-codes";
import { Button } from "@hype/ui/components/button";
import { useMutation } from "@tanstack/react-query";
import { ReplyIcon, XIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import {
	ComposerReply,
	useComposer,
} from "@/components/composer/composer-context";
import { replyPrompt } from "@/components/composer/composer-state";
import { SignInRequired } from "@/components/site/sign-in-required";
import { CommentBox, CommentBoxActions } from "@/components/social/comment-box";
import type { FeedComment } from "@/components/social/types";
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
import { addQuote } from "./quote";
import { REPLY_MAX_LENGTH } from "./reply-source";
import {
	type CommentItem,
	type CreateCommentResponse,
	rewardMessage,
} from "./types";

/** The reply composer's textarea (focus target after Post / Cancel / Reply). */
export const REPLY_INPUT_ID = "reply-input";

interface ComposerProps {
	/** The reply whose page this is: answered unless another one is picked. */
	focusId?: string | null;
	onCancelReply: () => void;
	onPosted: (comment: CommentItem) => void;
	/** `quoted` is in the box now. */
	onQuoted: () => void;
	/** A quote to put after what is written (#1233). */
	quoted: string | null;
	/** The reply being answered, picked with its Reply button. */
	replyTo: Pick<FeedComment, "author" | "id"> | null;
	threadId: string;
}

function Composer({
	threadId,
	focusId = null,
	replyTo,
	onCancelReply,
	onPosted,
	onQuoted,
	quoted,
}: ComposerProps) {
	const [content, setContent] = useState("");
	useEffect(() => {
		if (quoted) {
			setContent((draft) => addQuote(draft, quoted));
			onQuoted();
		}
	}, [onQuoted, quoted]);
	// In the page's floating composer, its errors show there, not as toasts.
	const bar = useComposer();
	const form = useFormErrors();
	const invalidateMe = useInvalidateMe();
	const attempt = useAttemptKey();
	// The bar folds back to its pill only with nothing in the box.
	const hasDraft = content.length > 0 || replyTo !== null;
	const barDispatch = bar?.dispatch;
	useEffect(() => {
		barDispatch?.({ has: hasDraft, type: "draft" });
	}, [barDispatch, hasDraft]);
	const post = useMutation({
		mutationFn: () => {
			const body = { content, replyTo: replyTo?.id ?? focusId };
			return api.post<CreateCommentResponse>(commentsUrl(threadId), body, {
				idempotencyKey: attempt.keyFor({ body, threadId }),
			});
		},
		onError: (error) => {
			if (bar) {
				bar.dispatch({ error: errorMessage(error), type: "failed" });
			} else {
				toast.error(errorMessage(error));
			}
		},
		onMutate: () => bar?.dispatch({ type: "submit" }),
		onSuccess: (r) => {
			attempt.reset();
			bar?.dispatch({ type: "sent" });
			setContent("");
			onCancelReply();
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
					() => post.mutate(),
					() => ({
						[REPLY_INPUT_ID]: content.trim() ? null : "Write a reply first.",
					})
				)}
			>
				{replyTo ? (
					<div className="flex items-center gap-1.5 pt-1 text-muted-foreground text-xs">
						<ReplyIcon className="size-3.5" />
						Replying to{" "}
						<span className="font-medium text-foreground">
							{plainPlayerName(replyTo.author.name)}
						</span>
						<Button
							aria-label="Cancel reply"
							className="max-md:size-10"
							onClick={() => {
								onCancelReply();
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
					aria-label={
						replyTo
							? `Reply to ${plainPlayerName(replyTo.author.name)}`
							: "Reply"
					}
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
