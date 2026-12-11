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

import { AuthorAvatar, AuthorLine } from "./author";
import { TimeAgo } from "./time-ago";
import type { ThreadCard as ThreadCardT } from "./types";

const HEX_RE = /^[0-9a-f]{3}(?:[0-9a-f]{3})?$/iu;

/** Forum thread card (feed interleave + profile Forum tab). */
export function ThreadCard({ thread }: { thread: ThreadCardT }) {
	return (
		<article className="hover:bg-muted/50 flex gap-3 rounded-2xl px-4 py-4 transition-colors">
			<AuthorAvatar author={thread.author} size="lg" />
			<div className="min-w-0 flex-1">
				<div className="flex items-start justify-between gap-2">
					<div className="min-w-0">
						<p className="text-muted-foreground text-sm">
							<AuthorLine author={thread.author} showLevel={false} /> posted in
							the forum
						</p>
						<Link
							className="mt-0.5 flex items-center gap-1.5 text-[17px] leading-snug font-bold hover:underline"
							href={`/forum/thread/${thread.id}` as Route}
							prefetch={false}
						>
							{thread.pinned ? <PinIcon className="size-3.5" /> : null}
							{thread.locked ? <LockIcon className="size-3.5" /> : null}
							{thread.poll ? <VoteIcon className="size-3.5" /> : null}
							<span className="truncate">{thread.title}</span>
						</Link>
					</div>
					<TimeAgo
						className="text-muted-foreground shrink-0 text-xs"
						date={thread.createdAt}
					/>
				</div>
				{thread.excerpt ? (
					<p className="text-muted-foreground mt-1 line-clamp-2 text-[15px]">
						{thread.excerpt}
					</p>
				) : null}
				<div className="text-muted-foreground mt-2 flex flex-wrap items-center gap-3 text-xs">
					<span className="inline-flex items-center gap-1">
						<EyeIcon className="size-3.5" />
						<span className="font-mono tabular-nums">{thread.viewCount}</span>
					</span>
					<span className="inline-flex items-center gap-1">
						<MessageSquareIcon className="size-3.5" />
						<span className="font-mono tabular-nums">
							{thread.commentCount}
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
