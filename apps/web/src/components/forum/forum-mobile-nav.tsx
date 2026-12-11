"use client";

import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@hype/ui/components/select";
import { cn } from "@hype/ui/lib/utils";
import { PlusIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { NavFeed } from "./forum-nav";
import { FEED_ITEMS, feedHref } from "./forum-nav";
import { categoryHref } from "./tag-pill";
import type { Category } from "./types";
import { FEED_LABELS } from "./types";

const ALL = "all";

/**
 * Compact forum navigation below `md`: a horizontally scrolling feed bar and
 * a tag select, so threads are visible without scrolling past the full nav.
 */
export function ForumMobileNav({
	activeFeed,
	activeCategory,
	categories,
}: {
	activeFeed: NavFeed;
	activeCategory: string | null;
	categories: Category[];
}) {
	const router = useRouter();
	const tagItems = [
		{ label: "All tags", value: ALL },
		...categories.map((c) => ({ label: c.name, value: c.id })),
	];
	return (
		<nav aria-label="Forum" className="space-y-2 md:hidden">
			<div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1">
				<Link
					aria-label="New Thread"
					className="bg-primary text-primary-foreground inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-medium"
					href={"/forum/new" as Route}
				>
					<PlusIcon className="size-4" />
					New
				</Link>
				{FEED_ITEMS.map(({ feed, icon: Icon }) => (
					<Link
						aria-current={activeFeed === feed ? "page" : undefined}
						className={cn(
							"inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors",
							activeFeed === feed
								? "bg-brand/15 text-foreground font-medium"
								: "text-muted-foreground"
						)}
						href={feedHref(feed, activeCategory)}
						key={feed}
					>
						<Icon className="size-3.5" />
						{FEED_LABELS[feed]}
					</Link>
				))}
			</div>
			<Select
				items={tagItems}
				onValueChange={(value) => {
					if (value === null) {
						return;
					}
					router.push(
						value === ALL ? ("/forum" as Route) : categoryHref(String(value))
					);
				}}
				value={activeCategory ?? ALL}
			>
				<SelectTrigger aria-label="Tag" className="w-full">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					{tagItems.map((item) => (
						<SelectItem key={item.value} value={item.value}>
							{item.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</nav>
	);
}
