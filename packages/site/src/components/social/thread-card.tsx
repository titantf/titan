import { Badge } from "@hype/ui/components/badge";
import {
	EyeIcon,
	LockIcon,
	MessageSquareIcon,
	PinIcon,
	VoteIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { Num } from "@/components/core/num";
import { AuthorAvatar, AuthorLine } from "./author";
import { TimeAgo } from "./time-ago";
import type { ThreadCard as ThreadCardT } from "./types";

const HEX_RE = /^[0-9a-f]{3}([0-9a-f]{3})?$/i;

/** Forum thread card (feed interleave + profile Forum tab). */
export function ThreadCard({ thread }: { thread: ThreadCardT }) {
	return (
		<article className="flex gap-3 rounded-2xl px-4 py-3 transition-colors hover:bg-muted/50">
			<AuthorAvatar author={thread.author} size="lg" />
			<div className="min-w-0 flex-1">
				<div className="flex items-start justify-between gap-2">
					<p className="min-w-0 text-muted-foreground text-sm">
						<AuthorLine author={thread.author} /> posted in the forum
					</p>
					<TimeAgo
						className="shrink-0 text-muted-foreground text-xs"
						date={thread.createdAt}
					/>
				</div>
				{/* Two lines over the whole card: beside the date a phone fits few words (#4527). */}
				<Link
					className="mt-0.5 flex items-start gap-1.5 font-bold text-[17px] leading-snug hover:underline [&>svg]:h-[1lh] [&>svg]:shrink-0"
					href={`/forum/thread/${thread.id}` as Route}
					prefetch={false}
				>
					{thread.pinned ? <PinIcon className="size-3.5" /> : null}
					{thread.locked ? <LockIcon className="size-3.5" /> : null}
					{thread.poll ? <VoteIcon className="size-3.5" /> : null}
					<span className="wrap-anywhere line-clamp-2 min-w-0">
						{thread.title}
					</span>
				</Link>
				{thread.excerpt ? (
					<p className="mt-1 line-clamp-2 text-[15px] text-muted-foreground">
						{thread.excerpt}
					</p>
				) : null}
				<div className="mt-2 flex flex-wrap items-center gap-3 text-muted-foreground text-xs">
					<span className="inline-flex items-center gap-1">
						<EyeIcon className="size-3.5" />
						<span className="font-mono tabular-nums">
							<Num value={thread.viewCount} />
						</span>
					</span>
					<span className="inline-flex items-center gap-1">
						<MessageSquareIcon className="size-3.5" />
						<span className="font-mono tabular-nums">
							<Num value={thread.commentCount} />
						</span>
					</span>
					{thread.tags.map((tag) => (
						<Badge
							key={tag.id}
							style={
								HEX_RE.test(tag.color)
									? { borderColor: `#${tag.color}` }
									: undefined
							}
							variant="outline"
						>
							{tag.name}
						</Badge>
					))}
				</div>
			</div>
		</article>
	);
}
