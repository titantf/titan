"use client";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import { useMutation } from "@tanstack/react-query";
import {
	BellIcon,
	BellOffIcon,
	FlagIcon,
	LinkIcon,
	PencilIcon,
	Trash2Icon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";
import { ActionsButton } from "@/components/core/actions-button";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { ReportContentDialog } from "@/components/support/report-content-dialog";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { errorToast } from "./feedback";
import { NewsMenuItems } from "./news/news-menu-items";
import { postHref } from "./post-href";
import type { FeedPost } from "./types";

/**
 * A feed post's actions menu and the dialogs it opens. A chunk of its own:
 * post-card.tsx draws a stand-in button and mounts this, open, on the first
 * press (see core/lazy-menu.tsx).
 */
export function PostMenu({
	post,
	onDeleted,
}: {
	post: FeedPost;
	onDeleted?: (id: string) => void;
}) {
	const [confirm, setConfirm] = useState(false);
	const [reporting, setReporting] = useState(false);
	const [subscribed, setSubscribed] = useState(post.subscribed);
	const me = useMe();
	/** Staff removing someone else's post: say so, not "your post". */
	const asStaff =
		post.canModerate &&
		Boolean(post.author) &&
		me.data?.user.id !== post.author?.id;
	const remove = useMutation({
		mutationFn: () => api.delete(`/api/social/posts/${post.id}`),
		onError: (error) => errorToast(error),
		onSuccess: () => {
			toast.success(asStaff ? "Post removed" : "Post deleted");
			onDeleted?.(post.id);
		},
	});
	const subscribe = useMutation({
		mutationFn: (next: boolean) =>
			api.put<{ subscribed: boolean }>(
				`/api/social/posts/${post.id}/subscription`,
				{
					subscribed: next,
				}
			),
		onError: (error) => errorToast(error),
		onSuccess: (data) => {
			setSubscribed(data.subscribed);
			toast.success(
				data.subscribed
					? "You will be notified about new comments."
					: "Notifications turned off for this post."
			);
		},
	});
	const signedIn = post.canReport || post.canDelete || post.canEdit;
	const copyLink = async () => {
		try {
			await navigator.clipboard.writeText(
				`${window.location.origin}${postHref(post.id)}`
			);
			toast.success("Link copied");
		} catch {
			toast.error("Could not copy the link");
		}
	};
	return (
		<>
			<DropdownMenu defaultOpen>
				<DropdownMenuTrigger render={<ActionsButton label="Post actions" />} />
				<DropdownMenuContent align="end" className="w-48">
					<DropdownMenuItem onClick={copyLink}>
						<LinkIcon /> Copy link
					</DropdownMenuItem>
					{signedIn ? (
						<DropdownMenuItem onClick={() => subscribe.mutate(!subscribed)}>
							{subscribed ? <BellOffIcon /> : <BellIcon />}
							{subscribed ? "Unsubscribe" : "Subscribe"}
						</DropdownMenuItem>
					) : null}
					{post.news && signedIn ? <NewsMenuItems bot={post.news.bot} /> : null}
					{post.canEdit ? (
						<DropdownMenuItem
							render={<Link href={`/activity/${post.id}?edit=1` as Route} />}
						>
							<PencilIcon /> Edit
						</DropdownMenuItem>
					) : null}
					{post.canReport ? (
						<DropdownMenuItem onClick={() => setReporting(true)}>
							<FlagIcon /> Report
						</DropdownMenuItem>
					) : null}
					{post.canDelete ? (
						<>
							<DropdownMenuSeparator />
							<DropdownMenuItem
								onClick={() => setConfirm(true)}
								variant="destructive"
							>
								<Trash2Icon /> {asStaff ? "Remove" : "Delete"}
							</DropdownMenuItem>
						</>
					) : null}
				</DropdownMenuContent>
			</DropdownMenu>
			<ConfirmDialog
				confirmLabel={asStaff ? "Remove" : "Delete"}
				description={
					asStaff
						? `Hides ${post.author?.name ?? "this player"}'s post from the activity feed. Everyone sees "deleted by an administrator" in its place. To give a reason or warn the author, use Moderation in the admin panel.`
						: "Your post will be permanently wiped from the activity feed."
				}
				destructive
				hold
				onConfirm={() => remove.mutate()}
				onOpenChange={setConfirm}
				open={confirm}
				title={asStaff ? "Remove this post?" : "Delete post?"}
			/>
			<ReportContentDialog
				onOpenChange={setReporting}
				open={reporting}
				targetId={post.id}
				type="post"
			/>
		</>
	);
}
