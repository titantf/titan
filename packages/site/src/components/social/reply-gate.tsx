"use client";

// Who may reply under a post (#788): the reply box, or why there is none,
// and a word when the author approves replies first.
import type { ReplyAudience, ReplyRules } from "@hype/contracts/social";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";
import { toast } from "@/lib/toast";
import type { CommentsLayout } from "./comment-layout";
import type { FeedComment } from "./types";

/** Said in place of the reply box under a patch note (a read-only archive). */
const CLOSED = "New comments are closed.";

/** Said in place of the reply box when the post's setting leaves the viewer out. */
const REPLY_LIMIT: Record<ReplyAudience, string> = {
	anyone: "You can't reply to this post.",
	followers: "Only the author's followers can reply to this post.",
	following: "Only profiles the author follows can reply to this post.",
	mentioned: "Only profiles mentioned in this post can reply to it.",
};

export interface ReplyGate {
	/** May reply (signed in, and the setting lets them). */
	canReply: boolean;
	/** Nobody may comment any more (the patch notes archive). */
	closed: boolean;
	/** Said in place of the reply box, when the setting leaves them out. */
	limit: string | null;
	/** Their replies wait for the author's approval. */
	reviewed: boolean;
	/** They wrote the post: they approve held replies. */
	reviews: boolean;
}

/** `closed`: the page knows it before the rules load, so no box flashes. */
export function replyGate(
	rules: ReplyRules | undefined,
	signedIn: boolean,
	closed = false
): ReplyGate {
	if (closed || rules?.closed) {
		return {
			canReply: false,
			closed: true,
			limit: CLOSED,
			reviewed: false,
			reviews: false,
		};
	}
	if (!(signedIn && rules)) {
		return {
			canReply: signedIn,
			closed: false,
			limit: null,
			reviewed: false,
			reviews: false,
		};
	}
	return {
		canReply: rules.canReply,
		closed: false,
		limit: rules.canReply ? null : REPLY_LIMIT[rules.replyAudience],
		reviewed: rules.canReply && rules.approveReplies && !rules.reviewsReplies,
		reviews: rules.reviewsReplies,
	};
}

/** Where the reply box goes, or the line that says comments are closed. */
export function gatePlace(
	gate: ReplyGate,
	layout: CommentsLayout,
	signedIn: boolean,
	hasBar: boolean
) {
	return {
		/** In the page's floating bar; a closed thread has no bar. */
		floats: hasBar && !gate.closed,
		/** The sheet pads its own text; a page's frame has the padding. */
		padded: layout === "sheet",
		/** The gate has the say; if not, the sign-in prompt shows. */
		shown: signedIn || gate.closed,
	};
}

export function RuleNote({ sheet, text }: { sheet: boolean; text: string }) {
	return (
		<p
			className={cn(
				"text-muted-foreground text-xs",
				sheet ? "px-4 py-2" : "py-1"
			)}
			data-testid="reply-rule"
		>
			{text}
		</p>
	);
}

/** The reply box, or why there is none, and a word when replies are reviewed. */
export function GatedComposer({
	children,
	gate,
	sheet,
}: {
	children: ReactNode;
	gate: ReplyGate;
	sheet: boolean;
}) {
	if (gate.limit) {
		return <RuleNote sheet={sheet} text={gate.limit} />;
	}
	return (
		<>
			{children}
			{gate.reviewed ? (
				<RuleNote
					sheet={sheet}
					text="The author approves replies before they show."
				/>
			) : null}
		</>
	);
}

/** A reply held for the author: off the post's count until approved. */
export function heldNotice(
	comment: FeedComment,
	onCountChange: ((delta: number) => void) | undefined
) {
	if (comment.awaitingApproval) {
		onCountChange?.(-1);
		toast.success("Sent. It shows once the author approves it.");
	}
}
