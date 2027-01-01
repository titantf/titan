"use client";

import type { ForumReplySort } from "@hype/contracts/forum";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { type InfiniteData, useInfiniteQuery } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Num } from "@/components/core/num";
import { MoreSkeleton } from "@/components/site/load-more";
import { QueryError } from "@/components/site/query-state";
import { SIDE_TITLE } from "@/components/site/section-title";
import { api } from "@/lib/api-client";
import { TAP_AREA } from "@/lib/tap-area";
import {
	type CommentsData,
	commentListKey,
	commentsUrl,
} from "./comments-query";
import { QuoteSelection } from "./quote-selection";
import { replyHref } from "./reply-href";
import { ReplyList, type ReplyMarks } from "./reply-list";
import { latestToJump, uniqueById } from "./reply-sort";
import { replyComment } from "./reply-source";
import { ReplyTools } from "./reply-tools";
import { flatReplies } from "./reply-view";
import { COMMENTS_PAGE_SIZE } from "./types";
import { type SoughtReply, useSoughtReply } from "./use-sought-reply";
import { useThreadReplies } from "./use-thread-replies";

// The box is in the page's HTML; the code of its editor comes after the
// thread itself (#966).
const ReplyComposer = dynamic(() =>
	import("./reply-composer").then((module) => module.ReplyComposer)
);

const REPLY_HASH = /^#comment-([a-f0-9]{24})$/;

/**
 * A link to a reply on a later page of a long thread (from a notification or
 * an old link) opens that reply's own page instead.
 */
function useFarReply(threadId: string, loaded: readonly { id: string }[]) {
	const router = useRouter();
	const checked = useRef(false);
	useEffect(() => {
		const open = () => {
			const id = REPLY_HASH.exec(window.location.hash)?.[1];
			if (id && !loaded.some((reply) => reply.id === id)) {
				router.replace(replyHref(threadId, id));
			}
		};
		// A link followed while the thread is open: a new reply is not loaded.
		window.addEventListener("hashchange", open);
		if (!checked.current) {
			checked.current = true;
			open();
		}
		return () => window.removeEventListener("hashchange", open);
	}, [loaded, router, threadId]);
}

/** "N replies" of a thread, drawn as a post's comments, with the reply box. */
export function ThreadComments({
	threadId,
	initial,
	signedIn,
	canComment,
	canReact,
	archived = false,
	locked,
	onChanged,
	marks,
	onSought,
	sort,
	sought,
}: {
	threadId: string;
	initial: CommentsData;
	signedIn: boolean;
	canComment: boolean;
	/** Its replies take reactions from the viewer (#6345). */
	canReact: boolean;
	/** Archived (#451): read-only, says so instead of the lock line. */
	archived?: boolean;
	locked: boolean;
	onChanged: () => void;
	marks: ReplyMarks;
	/** `sought` is on screen, or its own page opens. */
	onSought: () => void;
	/** The order `initial` is in; it lives in the address (#1237). */
	sort: ForumReplySort;
	/** A reply to go to, loaded or not: the first new one (#1231). */
	sought: SoughtReply | null;
}) {
	const [jump, setJump] = useState<{ id: string } | null>(null);
	const comments = useInfiniteQuery({
		getNextPageParam: (last: CommentsData) => last.nextCursor ?? undefined,
		initialData: {
			pageParams: [undefined],
			pages: [initial],
		} satisfies InfiniteData<CommentsData, string | undefined>,
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) =>
			api.get<CommentsData>(commentsUrl(threadId), {
				...(pageParam ? { cursor: pageParam } : {}),
				limit: COMMENTS_PAGE_SIZE,
				sort,
			}),
		queryKey: commentListKey(threadId, sort),
		staleTime: 15_000,
	});
	const { pages } = comments.data;
	const moreFailed =
		comments.isFetchNextPageError && !comments.isFetchingNextPage;
	const total = pages.at(-1)?.total ?? initial.total;
	const loaded = uniqueById(pages.flatMap((p) => p.items));
	const all = flatReplies(loaded);
	const replies = useThreadReplies(threadId, onChanged);
	useFarReply(threadId, all);
	const items = replies.withPosted(
		all.map((c) => replyComment(c, threadId, signedIn)),
		sort === "newest"
	);
	const latestId = latestToJump(
		pages[0]?.latestId,
		items,
		Boolean(comments.hasNextPage)
	);
	useSoughtReply({
		comments,
		items,
		onEnd: onSought,
		onFound: setJump,
		sought,
		threadId,
	});
	const quoteWords = (id: string, html: string) => {
		const comment = items.find((c) => c.id === id);
		if (comment) {
			replies.quoteWords(comment, html, comment);
		}
	};
	return (
		<section className="space-y-4">
			<div className="flex min-h-9 flex-wrap items-center gap-2">
				<h2 className={cn("mr-auto", SIDE_TITLE)}>
					<Num value={total} /> {total === 1 ? "reply" : "replies"}
				</h2>
				{total > 1 ? (
					<ReplyTools
						latestId={latestId}
						loaded={items.some((c) => c.id === latestId)}
						onJump={(id) => setJump({ id })}
						sort={sort}
						threadId={threadId}
					/>
				) : null}
			</div>
			{items.length > 0 ? (
				// The pictures line up with the thread above.
				<QuoteSelection
					className="-mx-4"
					onQuote={canComment ? quoteWords : null}
				>
					<ReplyList
						canReact={canReact}
						canReply={canComment}
						items={items}
						jump={jump}
						listId={threadId}
						marks={marks}
						replies={replies}
						threadId={threadId}
					/>
				</QuoteSelection>
			) : null}
			{comments.isFetchingNextPage ? (
				<MoreSkeleton
					className="h-16 rounded-xl"
					label="Loading more replies"
				/>
			) : null}
			{moreFailed ? (
				<QueryError
					error={comments.error}
					onRetry={() => comments.fetchNextPage()}
					title="Couldn't load more replies"
				/>
			) : null}
			{comments.hasNextPage && !comments.isFetchingNextPage && !moreFailed ? (
				<Button
					className={cn("w-full", TAP_AREA)}
					data-testid="comments-load-more"
					onClick={() => comments.fetchNextPage()}
					variant="outline"
				>
					{`Load more replies (${Math.max(total - all.length, 0)} more)`}
				</Button>
			) : null}
			<ReplyComposer
				archived={archived}
				canComment={canComment}
				findReply={(id) => items.find((c) => c.id === id)}
				locked={locked}
				onCancelReply={replies.cancelReply}
				onPosted={replies.onPosted}
				onQuoted={replies.onQuoted}
				quoted={replies.quoted}
				replyTo={replies.replyTo}
				signedIn={signedIn}
				threadId={threadId}
			/>
		</section>
	);
}
