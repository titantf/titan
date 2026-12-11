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
		<span className="text-muted-foreground flex shrink-0 items-center gap-3 font-mono text-xs tabular-nums">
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
			className="bg-card hover:bg-muted/50 relative flex items-center gap-2 rounded-lg border px-3 py-2 transition-colors"
			href={threadHref(thread.id)}
			prefetch={false}
		>
			<SnowCap />
			<StateIcons thread={thread} />
			<span className="min-w-0 flex-1 truncate text-sm font-medium">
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
				"group hover:bg-muted/40 relative border-b px-4 py-3 transition-colors last:border-b-0",
				fresh && "fade-in slide-in-from-top-1 animate-in"
			)}
		>
			<div className="flex items-start gap-3">
				<div className="min-w-0 flex-1 space-y-1">
					<h3 className="flex min-w-0 items-center gap-1.5 text-[15px] leading-snug font-medium">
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
						<p className="text-muted-foreground line-clamp-2 text-sm">
							{thread.excerpt}
						</p>
					) : null}
					<div className="text-muted-foreground relative z-10 flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-xs">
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
