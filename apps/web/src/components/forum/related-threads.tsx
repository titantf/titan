import { MessageSquareIcon } from "lucide-react";
import Link from "next/link";
import { Num } from "@/components/core/num";
import { SnowCap } from "@/components/seasonal/snow-cap";
import { RelativeTime } from "@/components/site/relative-time";
import { TagPill } from "./tag-pill";
import { threadHref } from "./thread-card";
import type { ThreadListItem } from "./types";

/** One related thread: title, 2-line excerpt, category, replies, last activity. */
function RelatedThreadCard({ thread }: { thread: ThreadListItem }) {
	const [category] = thread.tags;
	return (
		<article className="relative space-y-1 rounded-lg bg-card px-3 py-2.5 transition-colors hover:bg-muted/50">
			<SnowCap />
			<h3 className="line-clamp-2 font-medium text-sm leading-snug">
				<Link
					className="after:absolute after:inset-0 after:rounded-lg"
					href={threadHref(thread.id)}
					prefetch={false}
				>
					{thread.title}
				</Link>
			</h3>
			{thread.excerpt ? (
				<p className="line-clamp-2 text-muted-foreground text-xs leading-relaxed">
					{thread.excerpt}
				</p>
			) : null}
			<div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-muted-foreground text-xs">
				{category ? <TagPill className="relative z-10" tag={category} /> : null}
				<span
					className="inline-flex items-center gap-1 font-mono tabular-nums"
					title="Replies"
				>
					<MessageSquareIcon aria-hidden className="size-3.5" />
					<Num value={thread.comments} />
					<span className="sr-only">replies</span>
				</span>
				<RelativeTime date={thread.lastActivityAt} prefix="last activity" />
			</div>
		</article>
	);
}

/** Thread page sidebar: threads picked by category and topic, or trending ones. */
export function RelatedThreads({
	related,
}: {
	related: { items: ThreadListItem[]; kind: "tag" | "trending" };
}) {
	return (
		<section aria-labelledby="related-threads" className="space-y-2">
			<h2 className="font-medium text-sm" id="related-threads">
				{related.kind === "tag"
					? "Related discussions"
					: "Trending discussions"}
			</h2>
			{related.items.length > 0 ? (
				// Desktop: the sidebar is sticky, so the list scrolls instead of
				// running past the bottom of the window. Phones: below the thread.
				<div className="space-y-1.5 lg:max-h-[calc(100dvh-8rem)] lg:overflow-y-auto">
					{related.items.map((t) => (
						<RelatedThreadCard key={t.id} thread={t} />
					))}
				</div>
			) : (
				<p className="text-muted-foreground text-sm">No related discussions.</p>
			)}
		</section>
	);
}
