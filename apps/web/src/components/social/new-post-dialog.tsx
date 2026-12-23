"use client";

import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";

import { Composer, type GuestbookTarget } from "@/components/social/composer";

/**
 * The post composer over any page (#1552), opened by the plus button. Closing
 * it posts nothing and keeps the text, so a tap beside it loses no draft.
 * With `guestbook` it writes in that player's guestbook.
 */
export function NewPostDialog({
	guestbook,
	onOpenChange,
	open,
}: {
	guestbook: GuestbookTarget | null;
	onOpenChange: (open: boolean) => void;
	open: boolean;
}) {
	const queryClient = useQueryClient();
	// One draft for the feed and one for each guestbook.
	const drafts = useRef(new Map<string, string>());
	const place = guestbook?.steamId ?? "feed";
	const close = () => {
		drafts.current.delete(place);
		onOpenChange(false);
	};
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-[560px]">
				<DialogHeader>
					<DialogTitle>
						{guestbook ? `Write in ${guestbook.name}'s guestbook` : "New post"}
					</DialogTitle>
				</DialogHeader>
				<Composer
					autoFocus
					className="mx-0 my-0"
					guestbook={guestbook}
					inDialog
					initialText={drafts.current.get(place)}
					onCancel={close}
					onPosted={() => {
						close();
						queryClient.invalidateQueries({ queryKey: ["social", "feed"] });
					}}
					onText={(text) => {
						drafts.current.set(place, text);
					}}
				/>
			</DialogContent>
		</Dialog>
	);
}
