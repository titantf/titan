"use client";

import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import {
	ArrowUpRightIcon,
	ChevronDownIcon,
	ChevronUpIcon,
	NewspaperIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { useState } from "react";

import { countLabel } from "@/lib/format";

import { TimeAgo } from "../time-ago";
import { BotAvatar } from "./bot-mark";
import { OUTSIDE_LINK } from "./news-clipping";
import { useNewsLinks } from "./news-links";
import {
	displayHost,
	externalHref,
	GROUP_ROWS,
	sourceCount,
} from "./news-logic";
import type { NewsPost } from "./types";

function GroupRow({ post }: { post: NewsPost }) {
	const { news } = post;
	const href = externalHref(news.link);
	const host = displayHost(news.link);
	const body = (
		<>
			<BotAvatar bot={news.bot} className="mt-0.5 sm:mt-0" size="sm" />
			<span className="line-clamp-2 min-w-0 flex-1 font-semibold text-sm leading-snug sm:line-clamp-1">
				{news.title}
			</span>
			{host ? (
				<span className="hidden shrink-0 text-(--news-soft) text-xs sm:inline">
					{host}
				</span>
			) : null}
		</>
	);
	const row = "flex items-start gap-2.5 rounded-md px-2 py-1.5 sm:items-center";
	return (
		<li>
			{href ? (
				<a
					className={`${row} outline-none hover:bg-(--news-rule) focus-visible:ring-2 focus-visible:ring-ring`}
					href={href}
					{...OUTSIDE_LINK}
				>
					{body}
					<ArrowUpRightIcon
						aria-hidden="true"
						className="mt-0.5 size-3.5 shrink-0 text-(--news-soft) sm:mt-0"
					/>
					<span className="sr-only">(opens in a new tab)</span>
				</a>
			) : (
				<span className={row}>{body}</span>
			)}
		</li>
	);
}

/**
 * Three or more news posts in a row, folded into one card so bots never
 * fill the feed: one headline per line (each opens its item), and a button
 * that unfolds the full posts with their likes and replies.
 */
export function NewsGroup({
	posts,
	renderPost,
}: {
	posts: NewsPost[];
	renderPost: (post: NewsPost) => ReactNode;
}) {
	const [open, setOpen] = useState(false);
	const [newest] = posts;
	if (!newest) {
		return null;
	}
	const label = countLabel(posts.length, "news post");
	const sources = sourceCount(posts);
	const from =
		sources === 1 ? `from ${newest.news.bot.name}` : `from ${sources} sources`;

	if (open) {
		return (
			<section aria-label={label}>
				<div className="mx-4 mt-2 flex items-center justify-between gap-2 rounded-full bg-(--news-paper) py-1 pr-1 pl-4 text-(--news-ink)">
					<p className="min-w-0 truncate text-sm">
						<span className="font-semibold">{label}</span>{" "}
						<span className="text-(--news-soft)">{from}</span>
					</p>
					<Button
						aria-expanded="true"
						className="rounded-full hover:bg-(--news-rule) dark:hover:bg-(--news-rule)"
						onClick={() => setOpen(false)}
						size="sm"
						variant="ghost"
					>
						<ChevronUpIcon /> Fold
					</Button>
				</div>
				{posts.map(renderPost)}
			</section>
		);
	}

	const rows = posts.slice(0, GROUP_ROWS);
	const more = posts.length - rows.length;
	return (
		<article className="rounded-2xl transition-colors hover:bg-muted/50">
			<div className="flex gap-3 px-4 py-4">
				{/* Two sheets, one behind the other: more than one post. */}
				<span aria-hidden="true" className="relative size-10 shrink-0">
					<span className="absolute inset-0 translate-x-1 -translate-y-1 rounded-[10px] bg-(--news-paper)" />
					<span className="relative flex size-10 items-center justify-center rounded-[10px] bg-(--news-paper-strong) text-(--news-ink)">
						<NewspaperIcon className="size-5" />
					</span>
				</span>
				<div className="min-w-0 flex-1">
					<div className="flex items-start justify-between gap-2">
						<p className="min-w-0 truncate text-sm">
							<span className="font-medium">{label}</span>{" "}
							<span className="text-muted-foreground">{from}</span>
						</p>
						<span className="shrink-0 py-1 text-muted-foreground text-xs">
							<TimeAgo date={newest.createdAt} />
						</span>
					</div>
					<div className="news-clip mt-2">
						<ul className="px-1.5 pt-3 pb-1.5">
							{rows.map((post) => (
								<GroupRow key={post.id} post={post} />
							))}
						</ul>
						<div className="news-clip-foot mx-3.5 flex min-h-10 items-center py-1">
							<button
								aria-expanded="false"
								className="-mx-2 inline-flex items-center gap-1 rounded-md px-2 py-1.5 font-semibold text-sm outline-none hover:bg-(--news-rule) focus-visible:ring-2 focus-visible:ring-ring"
								onClick={() => setOpen(true)}
								type="button"
							>
								<ChevronDownIcon aria-hidden="true" className="size-4" />
								{more > 0
									? `Show all ${posts.length} posts (${more} more)`
									: `Show all ${posts.length} as posts`}
							</button>
						</div>
					</div>
				</div>
			</div>
		</article>
	);
}

/** The News scope with nothing in it. */
export function NewsEmpty() {
	const links = useNewsLinks();
	return (
		<Empty>
			<EmptyHeader>
				<EmptyTitle>No news to show</EmptyTitle>
				<EmptyDescription>
					News bots have not posted yet, or you have hidden or muted them.
				</EmptyDescription>
			</EmptyHeader>
			<EmptyContent>
				<Button
					nativeButton={false}
					render={<Link href={links.settings as Route} />}
					size="sm"
					variant="outline"
				>
					News settings
				</Button>
			</EmptyContent>
		</Empty>
	);
}
