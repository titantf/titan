"use client";

import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { useState } from "react";

import { PostForm } from "@/components/market/posts/post-form";
import { toast } from "@/lib/toast";

import { PostChooser } from "./outpost-titan";
import { PostTrade } from "./post-trade";
import type { TradeKind } from "./trade-kind";

/** The kind first, then its form. Closing the dialog starts over. */
function PostTradeSteps({ onClose }: { onClose: () => void }) {
	const [kind, setKind] = useState<TradeKind | null>(null);
	if (kind === "titan") {
		return <PostForm onCancel={onClose} onPosted={onClose} />;
	}
	if (kind === "tf2") {
		return (
			<PostTrade
				onCancel={onClose}
				onPosted={() => {
					toast.success("Your trade is posted.");
					onClose();
				}}
			/>
		);
	}
	return (
		<PostChooser
			onTf2={() => setKind("tf2")}
			onTitan={() => setKind("titan")}
		/>
	);
}

/**
 * Post an Outpost trade without leaving the page (#1525). A click beside the
 * dialog does not close it: the forms are long and would be lost.
 */
export function PostTradeDialog({
	open,
	onOpenChange,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	return (
		<Dialog disablePointerDismissal onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-4xl">
				<DialogHeader>
					<DialogTitle>Post a trade</DialogTitle>
					<DialogDescription>
						It shows on the Outpost and on your profile.
					</DialogDescription>
				</DialogHeader>
				<PostTradeSteps onClose={() => onOpenChange(false)} />
			</DialogContent>
		</Dialog>
	);
}
