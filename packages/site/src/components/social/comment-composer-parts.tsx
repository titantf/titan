"use client";

import { plainPlayerName } from "@hype/contracts/colour-codes";
import { XIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect } from "react";

import type { ComposerContextValue } from "@/components/composer/composer-context";

import type { PictureAttachments } from "@/hooks/use-picture-attachments";

import { CommentBox, CommentSendArrow } from "./comment-box";
import type { CommentsLayout } from "./comment-layout";
import { COMMENT_MAX_LENGTH } from "./comment-source";
import { replyLabel } from "./comment-threads";
import { MarkdownEditor } from "./markdown-editor";
import type { AuthorSummary, FeedComment } from "./types";

/* Shown once a picture is picked. */
const PictureStrip = dynamic(
	() => import("./picture-strip").then((m) => m.PictureStrip),
	{ ssr: false }
);

/** The picture props of a comment's editor, for every composer. */
export const pictureProps = (
	pictures: PictureAttachments,
	max = COMMENT_MAX_LENGTH
) => ({
	maxLength: max - pictures.length,
	onPictures: pictures.add,
	pictures: pictures.has ? (
		<PictureStrip className="pt-1 pb-1.5" pictures={pictures} />
	) : null,
});

/** Something to send: words, or pictures that are all there. */
export const canSendDraft = (
	draft: string,
	pictures: PictureAttachments
): boolean => pictures.ready && (pictures.has || draft.trim().length > 0);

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
	pictures,
	reply,
}: {
	editorKey: number;
	autoFocus: boolean;
	draft: string;
	onChange: (value: string) => void;
	onSend: () => void;
	pictures: PictureAttachments;
	reply: ReplyTarget | null;
}) {
	return (
		<CommentBox sheet>
			<MarkdownEditor
				autoFocus={autoFocus}
				items
				key={editorKey}
				minimal
				onChange={onChange}
				placeholder={
					reply
						? `Reply to ${plainPlayerName(reply.comment.author.name)}…`
						: "Add a comment…"
				}
				trailing={
					<CommentSendArrow
						canSend={
							canSendDraft(draft, pictures) &&
							draft.length + pictures.length <= COMMENT_MAX_LENGTH
						}
						label={reply ? "Post reply" : "Post comment"}
						onSend={onSend}
					/>
				}
				value={draft}
				{...pictureProps(pictures)}
			/>
		</CommentBox>
	);
}

/** Words, pictures or a reply target in the box. */
export const holdsDraft = (
	draft: string,
	hasPictures: boolean,
	reply: ReplyTarget | null
): boolean => draft.length > 0 || hasPictures || reply !== null;

/** Tells the page's reply bar whether the box holds a draft: it folds back to its pill only when empty (#487). */
export function useBarDraft(
	bar: ComposerContextValue | null,
	hasDraft: boolean
) {
	const dispatch = bar?.dispatch;
	useEffect(() => {
		dispatch?.({ has: hasDraft, type: "draft" });
	}, [dispatch, hasDraft]);
}

/** The box's empty text: in the reply bar it names the post's author. */
export function boxPlaceholder(
	layout: CommentsLayout,
	inBar: boolean,
	postAuthor: AuthorSummary | null
): string {
	if (inBar && postAuthor) {
		return `Reply to ${plainPlayerName(postAuthor.name)}…`;
	}
	return layout === "page" ? "Add a comment…" : "Write a comment…";
}
