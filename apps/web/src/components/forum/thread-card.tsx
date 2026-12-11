import { cn } from "@hype/ui/lib/utils";
import {
	BookmarkIcon,
	EyeIcon,
	ListChecksIcon,
	LockIcon,
	MessageSquareIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { SnowCap } from "@/components/seasonal/snow-cap";
import { RelativeTime } from "@/components/site/relative-time";
import { formatCompact } from "@/lib/format";
import { AuthorChip } from "./author-chip";
import { TagPill } from "./tag-pill";
import type { ThreadListItem } from "./types";

export const threadHref = (id: string) => `/forum/thread/${id}` as Route;

function Counters({ thread }: { thread: ThreadListItem }) {
	return (
		<span className="flex shrink-0 items-center gap-3 font-mono text-muted-foreground text-xs tabular-nums">
			<span className="inline-flex items-center gap-1" title="Views">
				<EyeIcon className="size-3.5" />
				{formatCompact(thread.views)}
			</span>
			<span className="inline-flex items-center gap-1" title="Comments">
				<MessageSquareIcon className="size-3.5" />
				{formatCompact(thread.comments)}
			</span>
		</span>
	);
}

function StateIcons({ thread }: { thread: ThreadListItem }) {
	return (
		<>
			{thread.pinned ? (
				<BookmarkIcon
					aria-label="Pinned"
					className="size-3.5 shrink-0 fill-current"
				/>
			) : null}
			{thread.locked ? (
				<LockIcon aria-label="Locked" className="size-3.5 shrink-0" />
			) : null}
			{thread.hasPoll ? (
				<ListChecksIcon
					aria-label="This thread contains a poll"
					className="size-3.5 shrink-0"
				/>
			) : null}
		</>
	);
}

/** Compact single-line card (legacy pinned variant). */
export function PinnedThreadCard({ thread }: { thread: ThreadListItem }) {
	return (
		<Link
			className="relative flex items-center gap-2 rounded-lg border bg-card px-3 py-2 transition-colors hover:bg-muted/50"
			href={threadHref(thread.id)}
			prefetch={false}
		>
			<SnowCap />
			<StateIcons thread={thread} />
			<span className="min-w-0 flex-1 truncate font-medium text-sm">
				{thread.title}
			</span>
			<Counters thread={thread} />
		</Link>
	);
}

export function ThreadCard({
	thread,
	fresh = false,
}: {
	thread: ThreadListItem;
	fresh?: boolean;
}) {
	return (
		<article
			className={cn(
				"group relative border-b px-4 py-3 transition-colors last:border-b-0 hover:bg-muted/40",
				fresh && "fade-in slide-in-from-top-1 animate-in"
			)}
		>
			<div className="flex items-start gap-3">
				<div className="min-w-0 flex-1 space-y-1">
					<h3 className="flex min-w-0 items-center gap-1.5 font-medium text-[15px] leading-snug">
						<StateIcons thread={thread} />
						<Link
							className="truncate after:absolute after:inset-0"
							href={threadHref(thread.id)}
							prefetch={false}
						>
							{thread.title}
						</Link>
					</h3>
					{thread.excerpt ? (
						<p className="line-clamp-2 text-muted-foreground text-sm">
							{thread.excerpt}
						</p>
					) : null}
					<div className="relative z-10 flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-muted-foreground text-xs">
						<AuthorChip author={thread.author} />
						<span>
							last activity{" "}
							<RelativeTime date={thread.lastActivityAt} withTitle />
						</span>
						{thread.tags.map((tag) => (
							<TagPill key={tag.id} tag={tag} />
						))}
					</div>
				</div>
				<Counters thread={thread} />
			</div>
		</article>
	);
}
