"use client";

import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { XIcon } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
import { postHref } from "@/components/social/post-href";

/**
 * A post opened from a list (the feed, a profile wall) over that list: the
 * intercepted /activity/[id] (app/(site)/@modal/(.)activity/[id], #175).
 * The address is the post's own, so a refresh or a shared link loads the
 * full page. Closing (the X, Escape, the backdrop, the phone drawer's
 * handle) goes Back, to the list where it was scrolled; the browser's Back
 * closes it the same way, since the list's history entry has no dialog.
 * Phones get the site's bottom drawer (half the screen at most), with the
 * post, its replies and the reply bar scrolling inside it.
 * A page inside it that wants the desktop width of the post page (the
 * author's Insights column) marks an element with `data-post-wide`.
 * Its side inset is `--post-inset`, for everything in it (#1519): what goes
 * inside brings no side padding, or takes it back (post-inset.ts).
 */
export function PostDialog({
	children,
	id,
}: {
	children: ReactNode;
	id: string;
}) {
	const router = useRouter();
	const pathname = usePathname();
	const onPost = pathname === postHref(id);
	const [open, setOpen] = useState(true);
	const [wasOnPost, setWasOnPost] = useState(onPost);
	// Forward to the post after closing it opens it again, should the
	// router have kept this dialog (closed) in its history.
	if (onPost !== wasOnPost) {
		setWasOnPost(onPost);
		if (onPost) {
			setOpen(true);
		}
	}
	// A slot keeps its last page through a navigation it doesn't match (a
	// link in the dialog to a profile or the post's Insights): it shows only
	// on the post's own address.
	if (!onPost) {
		return null;
	}
	return (
		<Dialog
			onOpenChange={setOpen}
			onOpenChangeComplete={(next) => {
				if (!next) {
					router.back();
				}
			}}
			open={open}
		>
			<DialogContent
				// The header and the body take the inset, not this box: the header
				// covers what scrolls under it from edge to edge.
				className="block px-0 pt-0 pb-4 [--composer-bottom:0rem] [--post-inset:1rem] sm:max-w-2xl xl:has-data-post-wide:max-w-5xl xl:has-data-post-wide:[--post-inset:1.5rem]"
				showCloseButton={false}
			>
				{/* Stays on top while the replies scroll, so Close is always
				    there (on a phone the drawer pins it under its handle). */}
				<div
					className="mb-1 flex items-center justify-between gap-2 bg-popover px-(--post-inset) pt-3 pb-2 sm:sticky sm:top-0 sm:z-20"
					data-slot="dialog-header"
				>
					<DialogTitle>Post</DialogTitle>
					<DialogClose render={<Button size="icon-sm" variant="ghost" />}>
						<XIcon />
						<span className="sr-only">Close</span>
					</DialogClose>
				</div>
				<div className="px-(--post-inset) [--post-bleed:1rem]">{children}</div>
			</DialogContent>
		</Dialog>
	);
}
