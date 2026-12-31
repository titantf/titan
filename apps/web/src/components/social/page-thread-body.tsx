"use client";

import type { CommentPageType } from "@hype/contracts/comment-pages";
import { Card } from "@hype/ui/components/card";
import { useQuery } from "@tanstack/react-query";
import { commentsQuery, pageThread } from "@/components/social/comment-query";
import { Comments } from "@/components/social/comments";
import {
	ReplyBar,
	useReplyOrder,
} from "@/components/social/insights/reply-bar";

export interface PageThreadProps {
	/** Nobody may comment any more: what is there stays. */
	closed?: boolean;
	/** The page's id, its number, or a map's name. */
	id: number | string;
	/** `inline`: inside a row of a list, without a card and a heading. */
	layout?: "inline" | "page";
	type: CommentPageType;
}

export function PageThreadBody({
	closed,
	id,
	layout = "page",
	type,
}: PageThreadProps) {
	const thread = pageThread(type, id);
	const order = useReplyOrder(thread);
	const { data } = useQuery(commentsQuery(thread));
	if (layout === "inline") {
		return <Comments closed={closed} count={0} postId={thread} />;
	}
	// As wide as the page's column, and with no padding of its own: the thread
	// has it, so its heading starts in line with the cards above.
	return (
		<Card className="gap-3">
			{data && data.items.length > 1 ? <ReplyBar order={order} /> : null}
			<Comments
				arrange={order.arrange}
				closed={closed}
				count={0}
				layout="page"
				postId={thread}
			/>
		</Card>
	);
}
