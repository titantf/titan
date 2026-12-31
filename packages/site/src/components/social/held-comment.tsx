"use client";

// A reply held for the post author's approval (#788): dimmed, "Waiting for
// approval", with Approve and Decline for the author or Withdraw for its writer.
import { plainPlayerName } from "@hype/contracts/colour-codes";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { CheckIcon, Trash2Icon, XIcon } from "lucide-react";
import { PostBody } from "@/components/social/photo-stack/post-body";
import { api } from "@/lib/api-client";
import { sendAttempt, useAttemptKeys } from "@/lib/attempt-keys";
import { isGone } from "@/lib/delete-gone";
import { toast } from "@/lib/toast";
import { AuthorAvatar, AuthorLine } from "./author";
import type { CommentItemProps } from "./comment-item";
import { ROW_LOOK } from "./comment-layout";
import { errorToast } from "./feedback";
import { PostRow } from "./post-row";
import type { FeedComment } from "./types";

/**
 * A reply held for the post author's approval (#788). The author approves
 * or declines it; its writer can take it back. Nobody else sees it.
 */
function HeldActions({
	comment,
	reviewsReplies,
	onApproved,
	onDropped,
}: {
	comment: FeedComment;
	reviewsReplies: boolean;
	onApproved: (comment: FeedComment) => void;
	onDropped: () => void;
}) {
	const path = `/api/social/pending-replies/${comment.id}`;
	const keys = useAttemptKeys();
	const failed = (error: unknown, fallback?: string) => {
		errorToast(error, fallback);
		// Handled already, here or by the other player (#5335).
		if (isGone(error)) {
			onDropped();
		}
	};
	const approve = useMutation({
		mutationFn: () =>
			sendAttempt(keys, "approve", (init) =>
				api.post<{ comment: FeedComment }>(`${path}/approve`, {}, init)
			),
		onError: (error) => failed(error, "Couldn't approve the reply."),
		onSuccess: ({ comment: approved }) => {
			toast.success("Reply approved");
			onApproved(approved);
		},
	});
	const drop = useMutation({
		mutationFn: () =>
			sendAttempt(keys, "drop", (init) => api.delete(path, undefined, init)),
		onError: (error) => failed(error),
		onSuccess: () => {
			toast.success(reviewsReplies ? "Reply declined" : "Reply withdrawn");
			onDropped();
		},
	});
	const busy = approve.isPending || drop.isPending;
	return (
		<div className="mt-1 -ml-2 flex items-center gap-1">
			{reviewsReplies ? (
				<>
					<Button
						aria-label={`Approve ${plainPlayerName(comment.author.name)}'s reply`}
						busy={busy}
						onClick={() => approve.mutate()}
						size="xs"
						variant="ghost"
					>
						<CheckIcon className="size-3.5" strokeWidth={2.5} />
						Approve
					</Button>
					<Button
						aria-label={`Decline ${plainPlayerName(comment.author.name)}'s reply`}
						busy={busy}
						className="text-muted-foreground"
						onClick={() => drop.mutate()}
						size="xs"
						variant="ghost"
					>
						<XIcon className="size-3.5" strokeWidth={2.5} />
						Decline
					</Button>
				</>
			) : (
				<Button
					busy={busy}
					className="text-muted-foreground"
					onClick={() => drop.mutate()}
					size="xs"
					variant="ghost"
				>
					<Trash2Icon className="size-3.5" />
					Withdraw
				</Button>
			)}
		</div>
	);
}

/** A held reply: dimmed, "Waiting for approval", and its approve controls. */
export function HeldComment({
	comment,
	layout,
	onDeleted,
	onApproved,
	reviewsReplies = false,
}: CommentItemProps) {
	const look = ROW_LOOK[layout];
	return (
		<li
			className={look.padding}
			data-comment=""
			data-comment-id={comment.id}
			data-held=""
		>
			<PostRow
				avatar={
					<AuthorAvatar
						author={comment.author}
						className={cn(look.avatar.className, "opacity-70")}
						size={look.avatar.size}
					/>
				}
				heading={<AuthorLine author={comment.author} />}
				when={<span className="font-medium">Waiting for approval</span>}
			>
				<PostBody
					className="mt-0.5 opacity-80"
					html={comment.html}
					textClassName={layout === "page" ? "text-[15px]" : undefined}
				/>
				<HeldActions
					comment={comment}
					onApproved={(approved) => onApproved?.(approved)}
					onDropped={onDeleted}
					reviewsReplies={reviewsReplies}
				/>
			</PostRow>
		</li>
	);
}
