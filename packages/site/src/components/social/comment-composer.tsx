"use client";

import { useState } from "react";

import {
	type PictureAttachments,
	usePictureAttachments,
} from "@/hooks/use-picture-attachments";
import { outcomeUncertain } from "@/lib/api-client";
import { withPictures } from "@/lib/picture-attachments";

import { CommentBox, CommentBoxActions } from "./comment-box";
import { canSendDraft, pictureProps } from "./comment-composer-parts";
import { COMMENT_MAX_LENGTH } from "./comment-source";
import { MarkdownEditor } from "./markdown-editor";

/**
 * The feed's reply box, the one composer of every comment thread on the site
 * (#1365): your avatar, the minimal editor with its tools (pictures and
 * GIFs, @mentions, emotes, which open as bottom drawers on phones) and the
 * brand pill that sends. The draft lives with the caller; see
 * `CommentComposer` for a box that keeps its own.
 */
export function CommentComposerCard({
	autoFocus,
	canSend,
	className,
	compact,
	draft,
	editorKey,
	hasDraft,
	label,
	maxLength = COMMENT_MAX_LENGTH,
	onCancel,
	onChange,
	onSend,
	pending,
	pictures,
	placeholder,
}: {
	autoFocus?: boolean;
	/** Defaults to: words, or pictures that are all there. */
	canSend?: boolean;
	className?: string;
	/** The smaller card of a list under a feed post or in a side column. */
	compact?: boolean;
	draft: string;
	/** The editor takes its text once: a new key starts it on `draft`. */
	editorKey: number;
	hasDraft: boolean;
	/** The send pill's word ("Comment"). */
	label?: string;
	maxLength?: number;
	onCancel: () => void;
	onChange: (value: string) => void;
	onSend: () => void;
	pending?: boolean;
	pictures: PictureAttachments;
	placeholder: string;
}) {
	return (
		<CommentBox className={className} compact={compact} {...pictures.dropZone}>
			<MarkdownEditor
				actions={
					<CommentBoxActions
						canSend={canSend ?? canSendDraft(draft, pictures)}
						hasDraft={hasDraft}
						label={label}
						onCancel={onCancel}
						onSend={onSend}
						pending={pending}
					/>
				}
				autoFocus={autoFocus}
				items
				key={editorKey}
				minimal
				onChange={onChange}
				placeholder={placeholder}
				rows={1}
				value={draft}
				{...pictureProps(pictures, maxLength)}
			/>
		</CommentBox>
	);
}

/**
 * `CommentComposerCard` with its own draft and pictures, for the threads
 * outside the feed (events, trades, giveaways, Workshop, profile walls).
 * `onSend` gets the text with the pictures' links; the box empties once it
 * resolves and keeps everything when it throws (the caller says why).
 */
export function CommentComposer({
	className,
	compact,
	label,
	maxLength = COMMENT_MAX_LENGTH,
	onSend,
	placeholder = "Write a comment…",
}: {
	className?: string;
	compact?: boolean;
	label?: string;
	maxLength?: number;
	onSend: (content: string) => Promise<unknown>;
	placeholder?: string;
}) {
	const pictures = usePictureAttachments();
	const [draft, setDraft] = useState("");
	const [editorKey, setEditorKey] = useState(0);
	const [pending, setPending] = useState(false);
	const restart = () => {
		setDraft("");
		setEditorKey((k) => k + 1);
	};
	const canSend =
		canSendDraft(draft, pictures) &&
		draft.length + pictures.length <= maxLength;
	const send = () => {
		const content = withPictures(draft, pictures.urls).trim();
		if (pending || !(canSend && content)) {
			return;
		}
		// As the feed's box does: the pictures go out with the text and come
		// back to the draft if it is refused.
		const sent = pictures.store.take();
		setPending(true);
		onSend(content).then(
			() => {
				pictures.store.posted(sent);
				restart();
				setPending(false);
			},
			(error: unknown) => {
				pictures.store.putBack(sent, outcomeUncertain(error), true);
				setPending(false);
			}
		);
	};
	return (
		<CommentComposerCard
			canSend={canSend}
			className={className}
			compact={compact}
			draft={draft}
			editorKey={editorKey}
			hasDraft={draft.length > 0 || pictures.has}
			label={label}
			maxLength={maxLength}
			onCancel={() => {
				pictures.store.clear();
				restart();
			}}
			onChange={setDraft}
			onSend={send}
			pending={pending}
			pictures={pictures}
			placeholder={placeholder}
		/>
	);
}
