import type { OwnReaction } from "@hype/contracts/reaction-state";
import { CircleCheckIcon, CircleXIcon, QuoteIcon } from "lucide-react";
import type { MenuAction } from "@/components/core/action-menu";
import type { FeedComment } from "@/components/social/types";
import type { ReplyMarks } from "./reply-list";
import type { ReplyReaction } from "./reply-reaction";

/** What the viewer can do with a reply; none of it in a closed thread. */
export interface ReplyActs {
	onQuote?: (comment: FeedComment) => void;
	/** Absent: its reactions are read-only (#1235). */
	onReact?: (reaction: ReplyReaction) => void;
}

/**
 * What a forum reply has and a post's comment does not: Quote, the answer and
 * emote reactions.
 */
export function replyExtras(
	comment: FeedComment,
	marks: ReplyMarks,
	{ onQuote, onReact }: ReplyActs
) {
	const { answerId, onAnswer } = marks;
	const answer = comment.id === answerId;
	return {
		answer,
		moreActions: (): MenuAction[] => {
			const actions: MenuAction[] = [];
			if (onQuote) {
				actions.push({
					icon: <QuoteIcon />,
					id: "quote",
					label: "Quote",
					onSelect: () => onQuote(comment),
				});
			}
			if (onAnswer) {
				actions.push({
					icon: answer ? <CircleXIcon /> : <CircleCheckIcon />,
					id: "answer",
					label: answer ? "Remove as answer" : "Mark as answer",
					onSelect: () => onAnswer(answer ? null : comment.id),
				});
			}
			return actions;
		},
		onReact: onReact
			? (reaction: OwnReaction) => onReact({ ...reaction, id: comment.id })
			: undefined,
	};
}
