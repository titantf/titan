"use client";

import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";
import type { CommentsLayout } from "./comment-layout";
import { MoreRepliesRow } from "./comment-rows";
import type { CommentSource } from "./comment-source";
import type { CommentThread } from "./comment-threads";
import { moreRepliesLabel, previewReplies } from "./reply-preview";
import type { FeedComment } from "./types";

/**
 * Comments, each with a short piece of the conversation under it (#1416): one
 * line runs down the pictures and nothing is indented, however deep it goes.
 * The rest is on the page of the reply it is under.
 */
export function CommentThreads({
	authorId,
	children,
	layout,
	linked,
	mine,
	onOpen,
	row,
	source,
	threads,
}: {
	/** Who wrote the post: their answers show first. */
	authorId?: string;
	/** After the last one. */
	children?: ReactNode;
	layout: CommentsLayout;
	/** "comment-<id>": a reply that must show, however deep it is. */
	linked: string;
	/** The viewer's replies written on this visit: they show too. */
	mine: ReadonlySet<string>;
	/** A comment's page is about to open from `at`. */
	onOpen: (at: FeedComment) => void;
	/** Draws one comment; `threaded`: an answer to it is right below. */
	row: (comment: FeedComment, threaded: boolean) => ReactNode;
	source: CommentSource;
	threads: CommentThread[];
}) {
	return (
		<ul className={cn(layout === "sheet" && "py-2")}>
			{threads.flatMap(({ comment, replies }) => {
				const { held, more, openId, shown } = previewReplies({
					authorId,
					comment,
					linked,
					mine,
					replies,
				});
				const chain = [comment, ...shown];
				const last = chain.at(-1) ?? comment;
				return [
					...chain.map((c) =>
						row(c, c !== last || more > 0 || held.length > 0)
					),
					...held.map((c) => row(c, false)),
					more > 0 ? (
						<MoreRepliesRow
							href={source.href(openId)}
							key={`${comment.id}-more`}
							label={moreRepliesLabel(more)}
							layout={layout}
							onOpen={() => onOpen(last)}
						/>
					) : null,
				];
			})}
			{children}
		</ul>
	);
}
