"use client";

import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { RadioGroup, RadioGroupItem } from "@hype/ui/components/radio-group";
import type { ReactNode } from "react";
import { useId, useState } from "react";

import { HoldButton } from "@/components/core/micro/hold-button";
import { countLabel } from "@/lib/format";
import type { TestState } from "./feed-test-panel";
import { FeedTestPanel } from "./feed-test-panel";
import type { AdminFeed } from "./types";

function Choice({
	id,
	value,
	title,
	children,
}: {
	id: string;
	value: string;
	title: string;
	children: ReactNode;
}) {
	return (
		<label
			className="flex cursor-pointer gap-3 rounded-xl bg-tint px-3.5 py-3 has-data-checked:bg-tint-strong"
			htmlFor={id}
		>
			<RadioGroupItem className="mt-0.5" id={id} value={value} />
			<span className="min-w-0">
				<span className="block font-medium text-sm">{title}</span>
				<span className="block text-muted-foreground text-xs">{children}</span>
			</span>
		</label>
	);
}

/**
 * Deleting a feed stops the bot for good. What happens to its old posts is
 * the staff member's choice, and keeping them is the default: players'
 * replies live under them.
 */
export function FeedDeleteDialog({
	feed,
	onOpenChange,
	onConfirm,
}: {
	/** The feed to delete; null closes the dialog. */
	feed: AdminFeed | null;
	onOpenChange: (open: boolean) => void;
	onConfirm: (feed: AdminFeed, removePosts: boolean) => void;
}) {
	const id = useId();
	const [posts, setPosts] = useState<"keep" | "remove">("keep");
	// The last feed stays on screen while the dialog fades out.
	const [shown, setShown] = useState(feed);
	if (feed && feed !== shown) {
		setShown(feed);
		setPosts("keep");
	}
	const count = countLabel(shown?.postCount ?? 0, "post");
	return (
		<Dialog onOpenChange={onOpenChange} open={Boolean(feed)}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>Delete {shown?.bot.name}?</DialogTitle>
					<DialogDescription>
						The bot stops for good and the feed leaves this list. This can not
						be undone. To stop it for a while, pause it instead.
					</DialogDescription>
				</DialogHeader>
				<RadioGroup
					aria-label="What happens to its posts"
					onValueChange={(value) =>
						setPosts(value === "remove" ? "remove" : "keep")
					}
					value={posts}
				>
					<Choice id={`${id}-keep`} title={`Keep its ${count}`} value="keep">
						They stay in the feed with their likes and replies. The bot's
						profile says the feed has ended.
					</Choice>
					<Choice
						id={`${id}-remove`}
						title={`Remove its ${count} too`}
						value="remove"
					>
						They leave the feed, with every reply under them. The bot's profile
						is removed.
					</Choice>
				</RadioGroup>
				<DialogFooter className="items-center gap-3">
					<p className="mr-auto text-muted-foreground text-xs">
						Written to the staff audit log.
					</p>
					<Button onClick={() => onOpenChange(false)} variant="outline">
						Cancel
					</Button>
					<HoldButton
						onConfirm={() => {
							if (shown) {
								onConfirm(shown, posts === "remove");
							}
						}}
						variant="destructive"
					>
						Hold to delete
					</HoldButton>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

/** "Test this feed" for a feed in the list: the page runs the test. */
export function FeedTestDialog({
	feed,
	state,
	onRetest,
	onOpenChange,
}: {
	feed: AdminFeed | null;
	state: TestState;
	onRetest: (feed: AdminFeed) => void;
	onOpenChange: (open: boolean) => void;
}) {
	const [shown, setShown] = useState(feed);
	if (feed && feed !== shown) {
		setShown(feed);
	}
	return (
		<Dialog onOpenChange={onOpenChange} open={Boolean(feed)}>
			<DialogContent className="sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle>Test {shown?.bot.name}</DialogTitle>
					<DialogDescription>
						One fetch of {shown?.url}. Nothing is posted and nothing changes.
					</DialogDescription>
				</DialogHeader>
				{shown ? <FeedTestPanel bot={shown.bot} state={state} /> : null}
				<DialogFooter>
					<Button
						disabled={state.status === "pending"}
						onClick={() => shown && onRetest(shown)}
						variant="outline"
					>
						Test again
					</Button>
					<Button onClick={() => onOpenChange(false)}>Close</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
