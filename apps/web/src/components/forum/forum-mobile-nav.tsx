"use client";

import { OptionSelect } from "@hype/ui/components/option-select";
import { PlusIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { SectionCount } from "@/components/site/section-count";
import { SubNav } from "@/components/site/sub-nav";
import { SubNavMore } from "@/components/site/sub-nav-more";
import {
	FORUM_FEEDS,
	type ForumTab,
	feedHref,
	type NavFeed,
	tagHref,
} from "@/config/forum-pages";
import { VOTES_PAGES } from "@/config/workshop-pages";
import { TAP_TALL } from "@/lib/tap-area";

import { FEED_ITEMS } from "./forum-nav";
import type { Category } from "./types";

const ALL = "all";

/**
 * The forum's feeds and votes below `lg`: the SubNav above the title. Ten tabs
 * are more than a tablet is wide: what does not fit goes under More.
 */
export function ForumFeedSubNav({
	activeFeed,
	activeCategory,
}: {
	activeFeed: ForumTab;
	activeCategory: string | null;
}) {
	return (
		<SubNav
			className="lg:hidden"
			items={[
				...FEED_ITEMS.map(({ feed }) => ({
					active: activeFeed === feed,
					href: feedHref(feed, activeCategory),
					title: FORUM_FEEDS[feed].label,
				})),
				{
					active: activeFeed === "votes",
					href: VOTES_PAGES.all.path,
					title: (
						<>
							Votes
							<SectionCount sections={["votes"]} />
						</>
					),
				},
			]}
			label="Forum feeds"
			more={SubNavMore}
		/>
	);
}

/**
 * The rest of the forum navigation below `lg`: a tag select and a New
 * Thread button, so threads are visible without scrolling past the full nav.
 * Search has a category menu of its own, so there only the button stays.
 */
export function ForumMobileNav({
	activeCategory,
	activeFeed,
	categories,
}: {
	activeCategory: string | null;
	activeFeed: NavFeed;
	categories: Category[];
}) {
	const router = useRouter();
	const tagItems = [
		{ label: "All tags", value: ALL },
		...categories.map((c) => ({ label: c.name, value: c.id })),
	];
	return (
		<nav
			aria-label="Forum tags"
			className="mb-4 flex justify-end gap-2 lg:hidden"
		>
			{activeFeed === "search" ? null : (
				<div className="min-w-0 flex-1">
					<OptionSelect
						aria-label="Tag"
						onValueChange={(value) => {
							router.push(tagHref(activeFeed, value === ALL ? null : value));
						}}
						options={tagItems}
						value={activeCategory ?? ALL}
					/>
				</div>
			)}
			<Link
				aria-label="New thread"
				className={`${TAP_TALL} inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 font-medium text-primary-foreground text-sm`}
				href={"/forum/new" as Route}
			>
				<PlusIcon className="size-4" />
				New
			</Link>
		</nav>
	);
}
