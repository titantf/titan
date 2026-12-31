import { cn } from "@hype/ui/lib/utils";
import {
	ArchiveIcon,
	BellIcon,
	CircleCheckIcon,
	ClockIcon,
	FlameIcon,
	HashIcon,
	LayoutGridIcon,
	PlusIcon,
	SearchIcon,
	SparklesIcon,
	TrophyIcon,
	VoteIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ComponentType } from "react";

import { SectionCount } from "@/components/site/section-count";
import {
	FORUM_FEEDS,
	type ForumTab,
	feedHref,
	type NavFeed,
	tagHref,
} from "@/config/forum-pages";
import { VOTES_PAGES } from "@/config/workshop-pages";

import { tagDotColor } from "./tag-pill";
import type { Category } from "./types";

export const FEED_ITEMS: {
	feed: NavFeed;
	icon: ComponentType<{ className?: string }>;
}[] = [
	{ feed: "overview", icon: LayoutGridIcon },
	{ feed: "new", icon: SparklesIcon },
	{ feed: "recent", icon: ClockIcon },
	{ feed: "trending", icon: FlameIcon },
	{ feed: "top", icon: TrophyIcon },
	{ feed: "subscribed", icon: BellIcon },
	{ feed: "search", icon: SearchIcon },
	{ feed: "solved", icon: CircleCheckIcon },
	{ feed: "archive", icon: ArchiveIcon },
];

const itemClass = (active: boolean) =>
	cn(
		"relative flex h-8 items-center gap-2 pr-2 pl-3 text-sm transition-colors before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full",
		active
			? "font-medium text-foreground before:bg-brand"
			: "text-muted-foreground hover:text-foreground"
	);

/**
 * Left column on desktop: New Thread, Feeds with the community votes, Tags
 * (legacy forum.php list view), in SubNav's type and colours with an accent
 * bar on the current one.
 */
export function ForumNav({
	activeFeed,
	activeCategory,
	categories,
}: {
	activeFeed: ForumTab;
	activeCategory: string | null;
	categories: Category[];
}) {
	const onVotes = activeFeed === "votes";
	return (
		<nav aria-label="Forum" className="space-y-5">
			<Link
				className="flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-primary font-medium text-primary-foreground text-sm transition-colors hover:bg-primary/80"
				href={"/forum/new" as Route}
			>
				<PlusIcon className="size-4" />
				New thread
			</Link>
			<div className="space-y-1">
				<p className="pl-3 font-medium text-muted-foreground text-xs uppercase tracking-wider">
					Feeds
				</p>
				{FEED_ITEMS.map(({ feed, icon: Icon }) => (
					<Link
						aria-current={activeFeed === feed ? "page" : undefined}
						className={itemClass(activeFeed === feed)}
						href={feedHref(feed, activeCategory)}
						key={feed}
					>
						<Icon className="size-4" />
						{FORUM_FEEDS[feed].label}
					</Link>
				))}
				<Link
					aria-current={onVotes ? "page" : undefined}
					className={itemClass(onVotes)}
					href={VOTES_PAGES.all.path}
				>
					<VoteIcon className="size-4" />
					Votes
					<SectionCount sections={["votes"]} />
				</Link>
			</div>
			<div className="space-y-1">
				<p className="pl-3 font-medium text-muted-foreground text-xs uppercase tracking-wider">
					Tags
				</p>
				<Link
					className={itemClass(!onVotes && activeCategory === null)}
					href={tagHref(activeFeed, null)}
				>
					<HashIcon className="size-4" />
					All
				</Link>
				{categories.map((c) => (
					<Link
						className={itemClass(activeCategory === c.id)}
						href={tagHref(activeFeed, c.id)}
						key={c.id}
						prefetch={false}
					>
						<span
							aria-hidden
							className="ml-1 size-2 rounded-full bg-muted-foreground"
							style={{ backgroundColor: tagDotColor(c.color) }}
						/>
						<span className="ml-0.5 truncate">{c.name}</span>
					</Link>
				))}
			</div>
		</nav>
	);
}
