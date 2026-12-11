"use client";

import { Button } from "@hype/ui/components/button";
import {
	useInfiniteQuery,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { Trash2Icon } from "lucide-react";
import { useState } from "react";
import { Prose } from "@/components/site/prose";
import { QueryState, SkeletonList } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { SIDE_TITLE } from "@/components/site/section-title";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { CommentBox, CommentBoxActions } from "@/components/social/comment-box";
import { MarkdownEditor } from "@/components/social/markdown-editor";
import { useMe } from "@/hooks/use-me";
import { ApiError, api } from "@/lib/api-client";
import { eventCommentsKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";
import { HostAvatar } from "./host-avatar";
import type { EventComment, EventCommentsPage } from "./types";

/**
 * Discussion thread (oldest first). Polling refetches the loaded pages: new
 * comments appear on the last page, or behind "Load more" once it is full.
 */
export function Comments({ eventId }: { eventId: string }) {
	const { data: me } = useMe();
	const queryClient = useQueryClient();
	const key = eventCommentsKey(eventId);
	const [message, setMessage] = useState("");

	const query = useInfiniteQuery({
		getNextPageParam: (lastPage: EventCommentsPage) =>
			lastPage.nextCursor ?? undefined,
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) =>
			api.get<EventCommentsPage>(`/api/events/${eventId}/comments`, {
				cursor: pageParam,
			}),
		queryKey: key,
		refetchInterval: livePoll(15_000),
	});
	const items: EventComment[] = [];
	const seen = new Set<string>();
	for (const page of query.data?.pages ?? []) {
		for (const c of page.items) {
			if (!seen.has(c.id)) {
				seen.add(c.id);
				items.push(c);
			}
		}
	}

	const post = useMutation({
		mutationFn: () => api.post(`/api/events/${eventId}/comments`, { message }),
		onError: (error) =>
			toast.error(error instanceof ApiError ? error.message : "Failed to post"),
		onSuccess: async () => {
			setMessage("");
			await queryClient.invalidateQueries({ queryKey: key });
		},
	});
	const remove = useMutation({
		mutationFn: (id: string) => api.delete(`/api/events/comments/${id}`),
		onSuccess: () => {
			toast.success("Comment deleted");
			queryClient.invalidateQueries({ queryKey: key });
		},
	});

	return (
		<section className="space-y-3">
			<h2 className={`flex items-baseline gap-2 ${SIDE_TITLE}`}>
				Discussion
				{items.length ? (
					<span className="font-normal font-sans text-base text-muted-foreground normal-case tabular-nums">
						{items.length}
					</span>
				) : null}
			</h2>
			<QueryState
				empty={
					<p className="rounded-2xl bg-card p-4 text-muted-foreground text-sm">
						No comments yet. Start the discussion.
					</p>
				}
				error={query.error}
				errorTitle="Couldn't load comments"
				isEmpty={items.length === 0}
				loading={query.isPending}
				onRetry={() => query.refetch()}
				skeleton={<SkeletonList className="h-16 w-full" count={2} />}
			>
				<ul className="space-y-2">
					{items.map((c) => (
						<li className="flex gap-3 rounded-2xl bg-card p-4" key={c.id}>
							<HostAvatar profile={c.author} />
							<div className="min-w-0 flex-1 space-y-1">
								<div className="flex items-center gap-2 text-xs">
									<span className="font-medium">
										{c.author?.name ?? "Unknown"}
									</span>
									<span
										className="text-muted-foreground"
										suppressHydrationWarning
									>
										<RelativeTime date={c.createdAt} />
									</span>
									{c.canDelete ? (
										<Button
											aria-label="Delete comment"
											className="ml-auto"
											onClick={() => remove.mutate(c.id)}
											size="icon-xs"
											variant="ghost"
										>
											<Trash2Icon />
										</Button>
									) : null}
								</div>
								<Prose html={c.html} />
							</div>
						</li>
					))}
				</ul>
			</QueryState>
			{query.hasNextPage ? (
				<Button
					disabled={query.isFetchingNextPage}
					onClick={() => query.fetchNextPage()}
					size="sm"
					variant="outline"
				>
					Load more
				</Button>
			) : null}
			{me ? (
				// The Home composer's card, like comments everywhere else.
				<CommentBox>
					<MarkdownEditor
						actions={
							<CommentBoxActions
								canSend={Boolean(message.trim())}
								hasDraft={message.length > 0}
								onCancel={() => setMessage("")}
								onSend={() => post.mutate()}
								pending={post.isPending}
							/>
						}
						maxLength={4000}
						minimal
						onChange={setMessage}
						placeholder="Write a comment…"
						rows={1}
						value={message}
					/>
				</CommentBox>
			) : (
				<div className="flex flex-wrap items-center gap-3 rounded-2xl bg-card p-4 text-muted-foreground text-sm">
					Sign in via Steam to comment.
					<SteamSignInButton />
				</div>
			)}
		</section>
	);
}
