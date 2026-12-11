import { cn } from "@hype/ui/lib/utils";
import {
	BellIcon,
	ClockIcon,
	FlameIcon,
	HashIcon,
	LayoutGridIcon,
	PlusIcon,
	SearchIcon,
	Settings2Icon,
	SparklesIcon,
	TrophyIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ComponentType } from "react";

import { hexColor } from "./author-chip";
import { categoryHref } from "./tag-pill";
import type { Category, ThreadFeed } from "./types";
import { FEED_LABELS } from "./types";

export type NavFeed = ThreadFeed | "overview";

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
];

export const feedHref = (feed: NavFeed, categoryId?: string | null) => {
	const base = categoryId ? `/forum/category/${categoryId}` : "/forum";
	return (feed === "overview" ? base : `${base}?feed=${feed}`) as Route;
};

const itemClass = (active: boolean) =>
	cn(
		"flex h-8 items-center gap-2 rounded-md px-2 text-sm transition-colors",
		active
			? "bg-muted font-medium text-foreground"
			: "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
	);

/** Left column: New Thread, Feeds, Tags (legacy forum.php list view). */
export function ForumNav({
	activeFeed,
	activeCategory,
	canManageTags = false,
	categories,
}: {
	activeFeed: NavFeed;
	activeCategory: string | null;
	/** Admins get a link to the tag manager (/forum/tags) under the tags. */
	canManageTags?: boolean;
	categories: Category[];
}) {
	return (
		<nav aria-label="Forum" className="space-y-5">
			<Link
				className="flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-primary font-medium text-primary-foreground text-sm transition-colors hover:bg-primary/80"
				href={"/forum/new" as Route}
			>
				<PlusIcon className="size-4" />
				New Thread
			</Link>
			<div className="space-y-1">
				<p className="px-2 font-medium text-muted-foreground text-xs uppercase tracking-wider">
					Feeds
				</p>
				{FEED_ITEMS.map(({ feed, icon: Icon }) => (
					<Link
						className={itemClass(activeFeed === feed)}
						href={feedHref(feed, activeCategory)}
						key={feed}
					>
						<Icon className="size-4" />
						{FEED_LABELS[feed]}
					</Link>
				))}
			</div>
			<div className="space-y-1">
				<p className="px-2 font-medium text-muted-foreground text-xs uppercase tracking-wider">
					Tags
				</p>
				<Link className={itemClass(activeCategory === null)} href="/forum">
					<HashIcon className="size-4" />
					All
				</Link>
				{categories.map((c) => (
					<Link
						className={itemClass(activeCategory === c.id)}
						href={categoryHref(c.id)}
						key={c.id}
						prefetch={false}
					>
						<span
							aria-hidden
							className="ml-1 size-2 rounded-full bg-muted-foreground"
							style={{ backgroundColor: hexColor(c.color) }}
						/>
						<span className="ml-0.5 truncate">{c.name}</span>
					</Link>
				))}
				{canManageTags ? (
					<Link className={itemClass(false)} href={"/forum/tags" as Route}>
						<Settings2Icon className="size-4" />
						Manage tags
					</Link>
				) : null}
			</div>
		</nav>
	);
}
