"use client";

import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";

import { Composer } from "@/components/social/composer";

/**
 * The post composer over any page (#1552), opened by the plus button. Closing
 * it posts nothing and keeps the text, so a tap beside it loses no draft.
 */
export function NewPostDialog({
	onOpenChange,
	open,
}: {
	onOpenChange: (open: boolean) => void;
	open: boolean;
}) {
	const queryClient = useQueryClient();
	const draft = useRef("");
	const close = () => {
		draft.current = "";
		onOpenChange(false);
	};
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-[560px]">
				<DialogHeader>
					<DialogTitle>New post</DialogTitle>
				</DialogHeader>
				<Composer
					autoFocus
					className="mx-0 my-0"
					inDialog
					initialText={draft.current}
					onCancel={close}
					onPosted={() => {
						close();
						queryClient.invalidateQueries({ queryKey: ["social", "feed"] });
					}}
					onText={(text) => {
						draft.current = text;
					}}
				/>
			</DialogContent>
		</Dialog>
	);
}
