import type { ForumSearchMatch } from "@hype/contracts/forum";
import { cn } from "@hype/ui/lib/utils";
import {
	ArchiveIcon,
	BookmarkIcon,
	CircleCheckIcon,
	CornerDownRightIcon,
	EyeIcon,
	ListChecksIcon,
	LockIcon,
	MessageSquareIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { Num } from "@/components/core/num";
import { SnowCap } from "@/components/seasonal/snow-cap";
import { RelativeTime } from "@/components/site/relative-time";
import { AwardTotal } from "@/components/social/award-mark";
import { AuthorChip } from "./author-chip";
import { replyHref } from "./reply-href";
import { TagPill } from "./tag-pill";
import type { ThreadListItem } from "./types";
import { newRepliesText } from "./unread";

export const threadHref = (id: string) => `/forum/thread/${id}` as Route;

function Counters({ thread }: { thread: ThreadListItem }) {
	return (
		<span className="flex shrink-0 items-center gap-3 font-mono text-muted-foreground text-xs tabular-nums">
			<span className="inline-flex items-center gap-1" title="Views">
				<EyeIcon className="size-3.5" />
				<Num value={thread.views} />
			</span>
			<span className="inline-flex items-center gap-1" title="Comments">
				<MessageSquareIcon className="size-3.5" />
				<Num value={thread.comments} />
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
			{thread.archived ? (
				<ArchiveIcon
					aria-label="Archived: read-only"
					className="size-3.5 shrink-0"
				/>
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

/** One of its replies is marked as the answer (#1238). */
function SolvedMark() {
	return (
		<span className="inline-flex h-5 shrink-0 items-center gap-1 rounded-full bg-success/15 px-2 font-medium text-[11px] text-success">
			<CircleCheckIcon aria-hidden className="size-3" />
			Solved
		</span>
	);
}

/** Replies by others since the viewer last opened the thread (#1231). */
function NewReplies({ count }: { count: number | undefined }) {
	if (!count) {
		return null;
	}
	return (
		<span
			className="inline-flex h-5 shrink-0 items-center rounded-full bg-primary/15 px-2 font-medium text-[11px] text-primary tabular-nums"
			title="New replies since you last opened this thread"
		>
			{newRepliesText(count)}
		</span>
	);
}

/** Compact single-line card (legacy pinned variant). */
export function PinnedThreadCard({ thread }: { thread: ThreadListItem }) {
	return (
		<Link
			className="relative flex items-center gap-2 rounded-lg bg-card px-3 py-2 transition-colors hover:bg-muted/50"
			href={threadHref(thread.id)}
			prefetch={false}
		>
			<SnowCap />
			<StateIcons thread={thread} />
			<span className="min-w-0 flex-1 truncate font-medium text-sm">
				{thread.title}
			</span>
			<NewReplies count={thread.newReplies} />
			{thread.solved ? <SolvedMark /> : null}
			<Counters thread={thread} />
		</Link>
	);
}

/** The reply a search found in this thread, linking to it (#1234). */
function ReplyMatch({
	threadId,
	match,
}: {
	threadId: string;
	match: ForumSearchMatch;
}) {
	return (
		<Link
			className="relative z-10 block rounded-lg border-l-2 bg-tint px-3 py-2 text-sm transition-colors hover:bg-tint-strong"
			href={replyHref(threadId, match.commentId)}
			prefetch={false}
		>
			<span className="flex min-w-0 items-center gap-1.5 text-muted-foreground text-xs">
				<CornerDownRightIcon aria-hidden className="size-3.5 shrink-0" />
				<span className="truncate">
					Reply by {match.author.name || "Unknown player"}
				</span>
				<span aria-hidden>·</span>
				<RelativeTime className="shrink-0" date={match.createdAt} withTitle />
			</span>
			<span className="mt-0.5 line-clamp-2 text-foreground/90">
				{match.excerpt}
			</span>
		</Link>
	);
}

/** Search results say in words that a thread is archived (#451). */
function ArchivedMark() {
	return (
		<span className="inline-flex h-5 items-center gap-1 rounded-full bg-tint px-2 text-[11px] text-muted-foreground">
			<ArchiveIcon aria-hidden className="size-3" />
			Archived
		</span>
	);
}

export function ThreadCard({
	thread,
	fresh = false,
	search = false,
}: {
	thread: ThreadListItem;
	fresh?: boolean;
	/** A search result: shows the matched reply and the "Archived" mark. */
	search?: boolean;
}) {
	const match = search ? thread.match : null;
	return (
		<article
			className={cn(
				"group relative border-b px-4 py-3 transition-colors last:border-b-0 hover:bg-muted/40",
				fresh && "fade-in slide-in-from-top-1 animate-in"
			)}
		>
			<div className="space-y-1">
				{/* The counts share the title's line only, so the line with the name has the
				    whole width of a phone. */}
				<div className="flex items-start gap-3">
					{/* Two lines, as a phone fits few words in one; the icons stay beside
					    the first. */}
					<h3 className="flex min-w-0 flex-1 items-start gap-1.5 font-medium text-[15px] leading-snug [&>svg]:h-[1lh]">
						<StateIcons thread={thread} />
						<Link
							className="wrap-anywhere line-clamp-2 min-w-0 after:absolute after:inset-0"
							href={threadHref(thread.id)}
							prefetch={false}
						>
							{thread.title}
						</Link>
					</h3>
					<Counters thread={thread} />
				</div>
				{match ? <ReplyMatch match={match} threadId={thread.id} /> : null}
				{!match && thread.excerpt ? (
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
					<AwardTotal awards={thread.awards} />
					<NewReplies count={thread.newReplies} />
					{thread.solved ? <SolvedMark /> : null}
					{search && thread.archived ? <ArchivedMark /> : null}
					{thread.tags.map((tag) => (
						<TagPill key={tag.id} tag={tag} />
					))}
				</div>
			</div>
		</article>
	);
}
