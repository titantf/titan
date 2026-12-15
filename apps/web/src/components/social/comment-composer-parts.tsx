"use client";

import { XIcon } from "lucide-react";

import { CommentBox, CommentSendArrow } from "./comment-box";
import { replyLabel } from "./comment-threads";
import { MarkdownEditor } from "./markdown-editor";
import type { FeedComment } from "./types";

export const COMMENT_MAX_LENGTH = 2000;

/** Who the draft answers, and the mention it was started with. */
export interface ReplyTarget {
	comment: FeedComment;
	mention: string;
}

/** "Replying to …" over the composer, with a button to call it off. */
export function ReplyingTo({
	target,
	onCancel,
}: {
	target: ReplyTarget;
	onCancel: () => void;
}) {
	return (
		<div className="-mb-1 flex items-center justify-between gap-2 pl-4 text-[13px] text-muted-foreground">
			<span className="min-w-0 truncate">
				Replying to{" "}
				<span className="font-semibold text-foreground">
					{replyLabel(target.comment.author)}
				</span>
			</span>
			<button
				aria-label="Cancel reply"
				className="-my-1 flex size-11 shrink-0 items-center justify-center rounded-full outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
				data-tap=""
				onClick={onCancel}
				type="button"
			>
				<XIcon aria-hidden="true" className="size-4" />
			</button>
		</div>
	);
}

/**
 * The phone sheet's composer, as in the Instagram and Threads apps: one
 * filled pill with a round send arrow, pinned above the keyboard.
 */
export function SheetComposer({
	editorKey,
	autoFocus,
	draft,
	onChange,
	onSend,
	reply,
}: {
	editorKey: number;
	autoFocus: boolean;
	draft: string;
	onChange: (value: string) => void;
	onSend: () => void;
	reply: ReplyTarget | null;
}) {
	return (
		<CommentBox sheet>
			<MarkdownEditor
				autoFocus={autoFocus}
				key={editorKey}
				maxLength={COMMENT_MAX_LENGTH}
				minimal
				onChange={onChange}
				placeholder={
					reply ? `Reply to ${reply.comment.author.name}…` : "Add a comment…"
				}
				trailing={
					<CommentSendArrow
						canSend={
							draft.trim().length > 0 && draft.length <= COMMENT_MAX_LENGTH
						}
						label={reply ? "Post reply" : "Post comment"}
						onSend={onSend}
					/>
				}
				value={draft}
			/>
		</CommentBox>
	);
}
