"use client";

// The right side of the Insights page (#924) with a post or reply open: its
// interactions, over the post insights every post has (#790).
import type { InsightPost } from "@hype/contracts/profile-insights";
import { Skeleton } from "@hype/ui/components/skeleton";
import { ChevronRightIcon, FileQuestionIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { EmptyState } from "@/components/admin/kit/surface";
import { Num } from "@/components/core/num";
import { QueryError } from "@/components/site/query-state";
import { commentHref, postHref } from "@/components/social/post-href";
import { TimeAgo } from "@/components/social/time-ago";

import { allInsightsHref } from "../post-insights-card";
import { PostInsightsPanel } from "../post-insights-page";
import { shownNumbers } from "./post-list";
import { useInsightPost } from "./queries";

/** Likes, comments, shares: what readers did, next to who saw it. */
function Interactions({ post }: { post: InsightPost }) {
	return (
		<section className="space-y-2">
			<h2 className="font-semibold">Interactions</h2>
			<dl className="grid grid-cols-3 gap-2">
				{shownNumbers(post)
					.filter(({ key }) => key !== "views")
					.map(({ key, label }) => (
						<div className="rounded-xl bg-tint p-3" key={key}>
							<dt className="text-muted-foreground text-sm">{label}</dt>
							<dd className="font-semibold text-2xl tabular-nums">
								<Num value={post[key]} />
							</dd>
						</div>
					))}
			</dl>
		</section>
	);
}

export function InsightPostView({
	id,
	player,
}: {
	id: string;
	player: string | undefined;
}) {
	const query = useInsightPost(id, player);
	const post = query.data;
	if (query.isPending) {
		return (
			<div aria-busy className="space-y-4">
				<span className="sr-only">Loading insights</span>
				<Skeleton className="h-14 rounded-xl" />
				<Skeleton className="h-24 rounded-xl" />
				<Skeleton className="h-64 rounded-xl" />
			</div>
		);
	}
	if (query.isError && !post) {
		return (
			<QueryError
				className="rounded-xl bg-tint"
				error={query.error}
				onRetry={() => query.refetch()}
				title="Couldn't load this post"
			/>
		);
	}
	if (!post) {
		return (
			<EmptyState
				hint="It may have been removed. Pick another one from the list."
				icon={FileQuestionIcon}
				title="This post isn't here."
			/>
		);
	}
	const reply = post.kind === "replies";
	// Plain strings: a union of both routes is too complex for the type check.
	const replyHref: string = commentHref(id);
	const ownHref: string = postHref(id);
	return (
		<PostInsightsPanel
			header={
				<header className="space-y-1.5">
					<h2 className="font-bold text-xl">
						{reply ? "Reply insights" : "Post insights"}
					</h2>
					<p className="line-clamp-3 break-words text-muted-foreground text-sm">
						{post.text || "Photo post"} · <TimeAgo date={post.createdAt} />
					</p>
					<Link
						className="flex w-fit items-center gap-0.5 font-semibold text-sm hover:underline"
						href={(reply ? replyHref : ownHref) as Route}
					>
						{reply ? "Open reply" : "Open post"}
						<ChevronRightIcon aria-hidden className="size-4" />
					</Link>
				</header>
			}
			key={id}
			// Who liked it is for its author alone.
			own={!player}
			post={{
				id,
				insights: allInsightsHref(id),
				likeCount: post.likes,
				text: post.text || "Photo post",
			}}
		>
			<Interactions post={post} />
		</PostInsightsPanel>
	);
}
