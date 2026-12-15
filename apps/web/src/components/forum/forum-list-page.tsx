import { hasRole } from "@hype/auth/role-rank";
import { RssIcon } from "lucide-react";
import { notFound } from "next/navigation";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { ApiError, apiGet, apiGetPublicForPage } from "@/lib/api";
import { getMe } from "@/lib/session";

import { hexColor } from "./author-chip";
import { ForumFeedSubNav, ForumMobileNav } from "./forum-mobile-nav";
import { ForumNav } from "./forum-nav";
import { ForumSearch } from "./forum-search";
import { PinnedThreadCard } from "./thread-card";
import { ThreadFeed } from "./thread-feed";
import {
	type Category,
	FEED_LABELS,
	type ThreadFeed as Feed,
	type FeedPage,
	SEARCH_MIN_LENGTH,
	THREAD_FEEDS,
	type ThreadListItem,
} from "./types";

export type ForumSearchParams = Promise<
	Record<string, string | string[] | undefined>
>;

const first = (v: string | string[] | undefined) =>
	(Array.isArray(v) ? v[0] : v) ?? "";

async function loadPinned(enabled: boolean): Promise<ThreadListItem[]> {
	if (!enabled) {
		return [];
	}
	const { items } = await apiGet<{ items: ThreadListItem[] }>(
		"/api/forum/threads/pinned"
	);
	return items;
}

function parseView(params: Record<string, string | string[] | undefined>) {
	const rawFeed = first(params.feed);
	const isOverview = !(THREAD_FEEDS as readonly string[]).includes(rawFeed);
	const feed: Feed = isOverview ? "new" : (rawFeed as Feed);
	return { feed, isOverview, q: first(params.q).slice(0, 100) };
}

function findCategoryParam(categories: Category[], categoryId: string | null) {
	if (!categoryId) {
		return null;
	}
	return (
		categories.find(
			(c) => c.id === categoryId || String(c.legacyId) === categoryId
		) ?? null
	);
}

async function loadFeed(
	feed: Feed,
	category: string | undefined,
	q: string
): Promise<{ initial: FeedPage | null; signInRequired: boolean }> {
	try {
		const initial = await apiGet<FeedPage>("/api/forum/threads", {
			category,
			feed,
			q: feed === "search" ? q : undefined,
		});
		return { initial, signInRequired: false };
	} catch (error) {
		if (error instanceof ApiError && error.status === 401) {
			return { initial: null, signInRequired: true };
		}
		throw error;
	}
}

/** "Live Feed" with its pulsing dot, beside a feed that refreshes itself. */
export function LiveBadge() {
	return (
		<span
			className="inline-flex items-center gap-1.5 text-muted-foreground text-xs"
			title="This feed automatically refreshes"
		>
			<span className="relative flex size-2">
				<span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-75 motion-reduce:hidden" />
				<span className="relative inline-flex size-2 rounded-full bg-success" />
			</span>
			Live Feed
		</span>
	);
}

function HeaderTitle({ category }: { category: Category | null }) {
	return (
		<span className="inline-flex items-center gap-2">
			{category ? (
				<span
					aria-hidden
					className="size-3 rounded-full bg-muted-foreground"
					style={{ backgroundColor: hexColor(category.color) }}
				/>
			) : null}
			{category ? category.name : "Community Forum"}
		</span>
	);
}

/** Legacy forum.php list view (overview / feeds / tag pages / search). */
export async function ForumListPage({
	searchParams,
	categoryId = null,
}: {
	searchParams: ForumSearchParams;
	categoryId?: string | null;
}) {
	const params = await searchParams;
	const { feed, isOverview, q } = parseView(params);
	const needsSearch = feed === "search" && q.trim().length < SEARCH_MIN_LENGTH;
	const showPinned = isOverview || feed === "new";
	const live = isOverview || feed === "new" || feed === "recent";
	const loadThreads = (categoryRef: string | undefined) =>
		Promise.all([
			needsSearch
				? { initial: null, signInRequired: false }
				: loadFeed(feed, categoryRef, q),
			loadPinned(showPinned && !categoryRef),
		]);
	// Categories are a shared, cached read (apiGetPublic). The overview and
	// feeds do not depend on them, so their threads load in parallel; only a
	// category page needs the resolved category first.
	const [{ items: categories }, overviewThreads, me] = await Promise.all([
		apiGetPublicForPage<{ items: Category[] }>("/api/forum/categories"),
		categoryId ? null : loadThreads(undefined),
		getMe(),
	]);
	// Admins edit the tags at /forum/tags (the page itself 404s for others).
	const canManageTags = Boolean(me && hasRole(me.user.role, "admin"));
	const category = findCategoryParam(categories, categoryId);
	if (categoryId && !category) {
		notFound();
	}
	const activeCategory = category?.id ?? null;
	const activeFeed = isOverview ? "overview" : feed;
	const [{ initial, signInRequired }, pinned] =
		overviewThreads ?? (await loadThreads(category?.id));

	const description = category
		? category.description
		: "Discussions, guides, suggestions and announcements.";

	return (
		<PageContainer>
			<ForumFeedSubNav
				activeCategory={activeCategory}
				activeFeed={activeFeed}
			/>
			<PageHeader
				actions={
					<a
						className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-muted-foreground text-sm hover:text-foreground"
						href="/api/forum/rss"
					>
						<RssIcon className="size-4" />
						RSS
					</a>
				}
				description={description}
				title={<HeaderTitle category={category} />}
			/>
			<ForumMobileNav activeCategory={activeCategory} categories={categories} />
			<div className="grid grid-cols-[minmax(0,1fr)] gap-6 md:grid-cols-[200px_minmax(0,1fr)]">
				<aside className="hidden md:sticky md:top-16 md:block md:self-start">
					<ForumNav
						activeCategory={activeCategory}
						activeFeed={activeFeed}
						canManageTags={canManageTags}
						categories={categories}
					/>
				</aside>
				<section className="min-w-0 space-y-4">
					{pinned.length > 0 ? (
						<div className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2">
							{pinned.map((t) => (
								<PinnedThreadCard key={t.id} thread={t} />
							))}
						</div>
					) : null}
					<div className="flex items-center justify-between">
						<h2 className="font-medium text-sm">{FEED_LABELS[activeFeed]}</h2>
						{live ? <LiveBadge /> : null}
					</div>
					{feed === "search" ? (
						<ForumSearch category={activeCategory} initial={q} />
					) : null}
					{signInRequired ? (
						<SignInRequired
							callbackURL={
								activeCategory
									? `/forum/category/${activeCategory}?feed=subscribed`
									: "/forum?feed=subscribed"
							}
							description="Sign in to see the threads you are subscribed to."
							title="You must be logged in to do this."
						/>
					) : null}
					{initial ? (
						<ThreadFeed
							category={activeCategory}
							feed={feed}
							initial={initial}
							live={live}
							q={feed === "search" ? q : undefined}
						/>
					) : null}
				</section>
			</div>
		</PageContainer>
	);
}
