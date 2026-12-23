import { CircleCheckIcon, CircleXIcon, QuoteIcon } from "lucide-react";
import type { MenuAction } from "@/components/core/action-menu";
import type { FeedComment } from "@/components/social/types";
import type { ReplyMarks } from "./reply-list";

/** What a forum reply has and a post's comment does not: Quote, the answer. */
export function replyExtras(
	comment: FeedComment,
	marks: ReplyMarks,
	/** Undefined: the thread takes no reply from the viewer. */
	onQuote: ((comment: FeedComment) => void) | undefined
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
	};
}
