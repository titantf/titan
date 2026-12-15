"use client";

import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@hype/ui/components/select";
import { PlusIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { SubNav } from "@/components/site/sub-nav";

import { FEED_ITEMS, feedHref, type NavFeed } from "./forum-nav";
import { categoryHref } from "./tag-pill";
import { type Category, FEED_LABELS } from "./types";

const ALL = "all";

/** The forum's feeds below `md`: the site's SubNav, above the title. */
export function ForumFeedSubNav({
	activeFeed,
	activeCategory,
}: {
	activeFeed: NavFeed;
	activeCategory: string | null;
}) {
	return (
		<SubNav
			className="md:hidden"
			items={FEED_ITEMS.map(({ feed }) => ({
				active: activeFeed === feed,
				href: feedHref(feed, activeCategory),
				title: FEED_LABELS[feed],
			}))}
			label="Forum feeds"
		/>
	);
}

/**
 * The rest of the forum navigation below `md`: a tag select and a New
 * Thread button, so threads are visible without scrolling past the full nav.
 */
export function ForumMobileNav({
	activeCategory,
	categories,
}: {
	activeCategory: string | null;
	categories: Category[];
}) {
	const router = useRouter();
	const tagItems = [
		{ label: "All tags", value: ALL },
		...categories.map((c) => ({ label: c.name, value: c.id })),
	];
	return (
		<nav aria-label="Forum tags" className="flex gap-2 md:hidden">
			<Select
				items={tagItems}
				onValueChange={(value) => {
					if (value === null) {
						return;
					}
					router.push(
						(value === ALL
							? "/forum"
							: (categoryHref(String(value)) as string)) as Route
					);
				}}
				value={activeCategory ?? ALL}
			>
				<SelectTrigger aria-label="Tag" className="min-w-0 flex-1">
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
			<Link
				aria-label="New Thread"
				className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 font-medium text-primary-foreground text-sm"
				href={"/forum/new" as Route}
			>
				<PlusIcon className="size-4" />
				New
			</Link>
		</nav>
	);
}
