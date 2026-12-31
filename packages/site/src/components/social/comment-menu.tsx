"use client";

// The "…" menu of a comment or a forum reply (copy, edit, hide again, report,
// delete) and the dialogs it opens: a chunk of its own, loaded on the first
// press or long-press (comment-item.tsx).
import { useMutation } from "@tanstack/react-query";
import {
	CopyIcon,
	EyeOffIcon,
	FlagIcon,
	LinkIcon,
	PencilIcon,
	Trash2Icon,
} from "lucide-react";
import { useState } from "react";
import { ActionMenu, type MenuAction } from "@/components/core/action-menu";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { ReportContentDialog } from "@/components/support/report-content-dialog";
import { deleteOrGone } from "@/lib/delete-gone";
import { platform } from "@/lib/platform";
import { toast } from "@/lib/toast";
import { CommentEditDialog } from "./comment-edit-dialog";
import { CommentMenuButton } from "./comment-menu-button";
import type { CommentSource } from "./comment-source";
import { errorToast } from "./feedback";
import type { FeedComment } from "./types";
import { countShare } from "./view-source";

async function copy(
	text: string,
	done: string,
	failed: string,
	onCopied?: () => void
) {
	try {
		await navigator.clipboard.writeText(text);
		toast.success(done);
		onCopied?.();
	} catch {
		toast.error(failed);
	}
}

/** Mounted open (core/lazy-menu.tsx); a bottom sheet on phones. */
export function CommentMenu({
	comment,
	moreActions,
	onDeleted,
	onEdited,
	onHide,
	onReported,
	source,
}: {
	comment: FeedComment;
	/** Rows before the ones every comment has (a forum reply's Quote). */
	moreActions?: () => MenuAction[];
	onDeleted: () => void;
	/** Without it the menu has no Edit (#908). */
	onEdited?: (comment: FeedComment) => void;
	/** A reported comment shown anyway: fold it again (#201). */
	onHide?: () => void;
	onReported: () => void;
	source: CommentSource;
}) {
	const [confirm, setConfirm] = useState(false);
	const [editing, setEditing] = useState(false);
	const [reporting, setReporting] = useState(false);
	const remove = useMutation({
		mutationFn: () => deleteOrGone(source.address(comment.id)),
		onError: (error) => errorToast(error),
		// The dialog is gone by now: say that it runs (#1533).
		onMutate: () => {
			toast.loading("Deleting the comment", {
				id: `delete-comment-${comment.id}`,
			});
		},
		onSettled: () => {
			toast.dismiss(`delete-comment-${comment.id}`);
		},
		onSuccess: () => {
			toast.success("Comment deleted");
			onDeleted();
		},
	});
	const actions: MenuAction[] = [
		...(moreActions?.() ?? []),
		{
			icon: <LinkIcon />,
			id: "copy-link",
			label: "Copy link",
			onSelect: () =>
				copy(
					`${platform().origin()}${source.href(comment.id)}`,
					"Link copied",
					"Could not copy the link",
					// A forum reply is no post of the feed.
					source.report === "comment" ? () => countShare(comment.id) : undefined
				),
		},
	];
	if (comment.message) {
		actions.push({
			icon: <CopyIcon />,
			id: "copy-text",
			label: "Copy text",
			onSelect: () =>
				copy(comment.message, "Copied", "Couldn't copy the comment"),
		});
	}
	if (comment.canEdit && onEdited) {
		actions.push({
			icon: <PencilIcon />,
			id: "edit",
			label: "Edit",
			onSelect: () => setEditing(true),
		});
	}
	if (onHide) {
		actions.push({
			icon: <EyeOffIcon />,
			id: "hide",
			label: "Hide again",
			onSelect: onHide,
		});
	}
	if (comment.canReport) {
		actions.push({
			icon: <FlagIcon />,
			id: "report",
			label: "Report",
			onSelect: () => setReporting(true),
		});
	}
	if (comment.canDelete) {
		actions.push({
			destructive: true,
			icon: <Trash2Icon />,
			id: "delete",
			label: "Delete",
			onSelect: () => setConfirm(true),
			section: true,
		});
	}
	return (
		<>
			<ActionMenu
				actions={actions}
				title="Comment actions"
				trigger={<CommentMenuButton />}
			/>
			{onEdited ? (
				<CommentEditDialog
					comment={comment}
					onEdited={onEdited}
					onOpenChange={setEditing}
					open={editing}
					source={source}
				/>
			) : null}
			<ConfirmDialog
				confirmLabel="Delete"
				description={`This comment will be removed from ${source.under}.`}
				destructive
				onConfirm={() => remove.mutate()}
				onOpenChange={setConfirm}
				open={confirm}
				title="Delete comment?"
			/>
			<ReportContentDialog
				onOpenChange={setReporting}
				onReported={onReported}
				open={reporting}
				targetId={comment.id}
				type={source.report}
			/>
		</>
	);
}
