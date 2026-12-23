"use client";

// The author changes the text of their comment (#908) in the box it was
// written in, its pictures as cards (#1574). A dialog on desktop, the bottom
// drawer on phones; the replaced text stays in the edit history.
import { Button } from "@hype/ui/components/button";
import { DialogFooter } from "@hype/ui/components/dialog";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { usePictureAttachments } from "@/hooks/use-picture-attachments";
import { outcomeUncertain } from "@/lib/api-client";
import { editedContent, splitPictures } from "@/lib/picture-attachments";
import { toast } from "@/lib/toast";
import { CommentComposerCard } from "./comment-composer";
import { canSendDraft } from "./comment-composer-parts";
import type { CommentSource } from "./comment-source";
import { EditDialog, type EditDialogForm, useEditGuard } from "./edit-dialog";
import { errorToast } from "./feedback";
import type { FeedComment } from "./types";

type FormProps = EditDialogForm & {
	comment: FeedComment;
	onEdited: (comment: FeedComment) => void;
	source: CommentSource;
};

/** After a save, for both forms. */
const saved =
	({ onEdited, onSaved }: Pick<FormProps, "onEdited" | "onSaved">) =>
	(comment: FeedComment) => {
		toast.success("Comment updated");
		onEdited(comment);
		onSaved();
	};

/** A comment on a post: the thread's own composer. */
function CardForm({
	comment,
	guard,
	onCancel,
	onEdited,
	onSaved,
	source,
}: FormProps) {
	const [start] = useState(() => splitPictures(comment.message));
	const [text, setText] = useState(start.text);
	const pictures = usePictureAttachments(start.urls);
	const content = editedContent(comment.message, text, pictures.urls);
	// A picture on its way is not in `content` yet.
	const dirty = content !== comment.message || !pictures.ready;
	const save = useMutation({
		mutationFn: () => source.saveEdit(comment.id, content),
		onError: (error, _input, sent) => {
			pictures.store.failed(sent ?? [], outcomeUncertain(error));
			errorToast(error);
		},
		onMutate: () => pictures.store.send(),
		onSuccess: saved({ onEdited, onSaved }),
	});
	useEditGuard(guard, { busy: save.isPending, dirty });
	return (
		<CommentComposerCard
			autoFocus
			canSend={
				canSendDraft(text, pictures) && content.length <= source.maxLength
			}
			draft={text}
			editorKey={0}
			hasDraft
			label="Save"
			maxLength={source.maxLength}
			onCancel={onCancel}
			onChange={setText}
			onSend={() => (dirty ? save.mutate() : onSaved())}
			pending={save.isPending}
			pictures={pictures}
			placeholder="Write a comment…"
		/>
	);
}

/** A forum reply: the forum's own editor. */
function EditorForm({
	comment,
	Editor,
	guard,
	onCancel,
	onEdited,
	onSaved,
	source,
}: FormProps & { Editor: NonNullable<CommentSource["Editor"]> }) {
	const [content, setContent] = useState(comment.message);
	const dirty = content !== comment.message;
	const save = useMutation({
		mutationFn: () => source.saveEdit(comment.id, content),
		onError: (error) => errorToast(error),
		onSuccess: saved({ onEdited, onSaved }),
	});
	useEditGuard(guard, { busy: save.isPending, dirty });
	const ready =
		content.trim() !== "" && content.length <= source.maxLength && dirty;
	return (
		<>
			<Editor
				aria-label="Comment"
				autoFocus
				maxLength={source.maxLength}
				onChange={setContent}
				value={content}
			/>
			<DialogFooter>
				<Button onClick={onCancel} variant="ghost">
					Cancel
				</Button>
				<Button
					disabled={!ready || save.isPending}
					onClick={() => save.mutate()}
				>
					{save.isPending ? "Saving…" : "Save"}
				</Button>
			</DialogFooter>
		</>
	);
}

export function CommentEditDialog({
	comment,
	onEdited,
	onOpenChange,
	open,
	source,
}: {
	comment: FeedComment;
	onEdited: (comment: FeedComment) => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	source: CommentSource;
}) {
	return (
		<EditDialog
			description="Readers can open the earlier versions."
			kept="The comment"
			onOpenChange={onOpenChange}
			open={open}
			title="Edit comment"
		>
			{(form) => {
				const props = { ...form, comment, onEdited, source };
				return source.Editor ? (
					<EditorForm {...props} Editor={source.Editor} />
				) : (
					<CardForm {...props} />
				);
			}}
		</EditDialog>
	);
}
