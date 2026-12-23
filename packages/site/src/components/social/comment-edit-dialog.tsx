"use client";

// The author changes the text of their comment (#908). A dialog on desktop,
// the bottom drawer on phones; the replaced text stays in the edit history.
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "@/lib/toast";
import type { CommentSource } from "./comment-source";
import { errorToast } from "./feedback";
import { MarkdownEditor } from "./markdown-editor";
import type { FeedComment } from "./types";

function EditForm({
	comment,
	onClose,
	onEdited,
	source,
}: {
	comment: FeedComment;
	onClose: () => void;
	onEdited: (comment: FeedComment) => void;
	source: CommentSource;
}) {
	const [content, setContent] = useState(comment.message);
	const save = useMutation({
		mutationFn: () => source.saveEdit(comment.id, content),
		onError: (error) => errorToast(error),
		onSuccess: (saved) => {
			toast.success("Comment updated");
			onEdited(saved);
			onClose();
		},
	});
	const ready =
		content.trim() !== "" &&
		content.length <= source.maxLength &&
		content !== comment.message;
	return (
		<>
			{source.Editor ? (
				<source.Editor
					aria-label="Comment"
					autoFocus
					maxLength={source.maxLength}
					onChange={setContent}
					value={content}
				/>
			) : (
				<MarkdownEditor
					aria-label="Comment"
					autoFocus
					items
					maxLength={source.maxLength}
					onChange={setContent}
					rows={3}
					value={content}
				/>
			)}
			<DialogFooter>
				<Button onClick={onClose} variant="ghost">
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
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-[560px]">
				<DialogHeader>
					<DialogTitle>Edit comment</DialogTitle>
					<DialogDescription>
						Readers can open the earlier versions.
					</DialogDescription>
				</DialogHeader>
				<EditForm
					comment={comment}
					onClose={() => onOpenChange(false)}
					onEdited={onEdited}
					source={source}
				/>
			</DialogContent>
		</Dialog>
	);
}
