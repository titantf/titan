import { RssIcon } from "lucide-react";
import { notFound } from "next/navigation";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { FORUM_FEEDS, feedHref, type NavFeed } from "@/config/forum-pages";
import { ApiError, apiGet, apiGetPublicForPage } from "@/lib/api";
import { TAP_TALL } from "@/lib/tap-area";

import { CategoryWatchButton } from "./category-watch-button";
import { ForumFeedSubNav, ForumMobileNav } from "./forum-mobile-nav";
import { ForumNav } from "./forum-nav";
import { ForumSearch } from "./forum-search";
import {
	parseSearchFilters,
	type SearchQuery,
	searchQuery,
} from "./search-options";
import { tagDotColor } from "./tag-pill";
import { PinnedThreadCard } from "./thread-card";
import { ThreadFeed } from "./thread-feed";
import {
	type Category,
	type ThreadFeed as Feed,
	type FeedPage,
	SEARCH_MIN_LENGTH,
	type ThreadListItem,
} from "./types";

export type ForumSearchParams = Promise<
	Record<string, string | string[] | undefined>
>;

const first = (v: string | string[] | undefined) =>
	(Array.isArray(v) ? v[0] : v) ?? "";

/** The pinned threads, of one category on its page: its feed leaves them out. */
async function loadPinned(
	enabled: boolean,
	category: string | undefined
): Promise<ThreadListItem[]> {
	if (!enabled) {
		return [];
	}
	const { items } = await apiGet<{ items: ThreadListItem[] }>(
		"/api/forum/threads/pinned",
		{ category }
	);
	return items;
}

/** What the Search page looks for; the other feeds take no filters. */
function parseSearch(params: Record<string, string | string[] | undefined>) {
	return {
		filters: parseSearchFilters(first(params.date), first(params.sort)),
		q: first(params.q).slice(0, 100),
	};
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
	q: string,
	search: SearchQuery
): Promise<{ initial: FeedPage | null; signInRequired: boolean }> {
	try {
		const initial = await apiGet<FeedPage>("/api/forum/threads", {
			category,
			feed,
			...(feed === "search" ? { q, ...search } : {}),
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

export function HeaderTitle({ category }: { category: Category | null }) {
	return (
		<span className="inline-flex items-center gap-2">
			{category ? (
				<span
					aria-hidden
					className="size-3 shrink-0 rounded-full bg-muted-foreground"
					style={{ backgroundColor: tagDotColor(category.color) }}
				/>
			) : null}
			{category ? category.name : "Community Forum"}
		</span>
	);
}

/** Watching the category (#1232), and the forum's feed. */
export function HeaderActions({ category }: { category: Category | null }) {
	return (
		<>
			{category ? <CategoryWatchButton category={category} /> : null}
			<a
				className={`${TAP_TALL} inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-muted-foreground text-sm hover:text-foreground`}
				href="/api/forum/rss"
			>
				<RssIcon className="size-4" />
				RSS
			</a>
		</>
	);
}

/** What the Archive tab holds (#451); nothing on the other feeds. */
function ArchiveNote({ feed }: { feed: Feed }) {
	if (feed !== "archive") {
		return null;
	}
	return (
		<p className="text-muted-foreground text-sm">
			Threads nobody has replied to for a long time move here. They stay
			readable and searchable, but are read-only.
		</p>
	);
}

/** Legacy forum.php list view: a page per feed, on the forum or on one tag. */
export async function ForumListPage({
	feed: activeFeed,
	searchParams,
	categoryId = null,
}: {
	feed: NavFeed;
	/** Search only: its term, date and order. */
	searchParams?: ForumSearchParams;
	categoryId?: string | null;
}) {
	const { filters, q } = parseSearch((await searchParams) ?? {});
	const isOverview = activeFeed === "overview";
	const feed: Feed = activeFeed === "overview" ? "new" : activeFeed;
	const needsSearch = feed === "search" && q.trim().length < SEARCH_MIN_LENGTH;
	const search = searchQuery(filters);
	const showPinned = isOverview || feed === "new";
	const live = isOverview || feed === "new" || feed === "recent";
	const loadThreads = (categoryRef: string | undefined) =>
		Promise.all([
			needsSearch
				? { initial: null, signInRequired: false }
				: loadFeed(feed, categoryRef, q, search),
			loadPinned(showPinned, categoryRef),
		]);
	// Categories are a shared, cached read (apiGetPublic). The overview and
	// feeds do not depend on them, so their threads load in parallel; only a
	// category page needs the resolved category first.
	const [{ items: categories }, overviewThreads] = await Promise.all([
		apiGetPublicForPage<{ items: Category[] }>("/api/forum/categories"),
		categoryId ? null : loadThreads(undefined),
	]);
	const category = findCategoryParam(categories, categoryId);
	if (categoryId && !category) {
		notFound();
	}
	const activeCategory = category?.id ?? null;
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
				actions={<HeaderActions category={category} />}
				description={description}
				title={<HeaderTitle category={category} />}
			/>
			<ForumMobileNav
				activeCategory={activeCategory}
				activeFeed={activeFeed}
				categories={categories}
			/>
			<div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[200px_minmax(0,1fr)]">
				<aside className="hidden lg:sticky lg:top-16 lg:block lg:self-start">
					<ForumNav
						activeCategory={activeCategory}
						activeFeed={activeFeed}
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
						<h2 className="font-medium text-sm">
							{FORUM_FEEDS[activeFeed].label}
						</h2>
						{live ? <LiveBadge /> : null}
					</div>
					<ArchiveNote feed={feed} />
					{feed === "search" ? (
						<ForumSearch
							categories={categories}
							category={activeCategory}
							filters={filters}
							initial={q}
							// A new address (Back, Forward, a filter) shows its own term.
							key={`${activeCategory}|${q}|${filters.date}|${filters.sort}`}
						/>
					) : null}
					{signInRequired ? (
						<SignInRequired
							callbackURL={feedHref(feed, activeCategory)}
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
							search={feed === "search" ? search : undefined}
						/>
					) : null}
				</section>
			</div>
		</PageContainer>
	);
}
