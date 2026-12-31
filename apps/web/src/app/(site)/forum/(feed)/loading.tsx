import {
	HeaderActions,
	HeaderTitle,
	LiveBadge,
} from "@/components/forum/forum-list-page";
import {
	ForumFeedSubNav,
	ForumMobileNav,
} from "@/components/forum/forum-mobile-nav";
import { ForumNav } from "@/components/forum/forum-nav";
import {
	SAMPLE_CATEGORIES,
	SAMPLE_PINNED,
	SAMPLE_THREADS,
} from "@/components/forum/samples";
import { PinnedThreadCard } from "@/components/forum/thread-card";
import { ThreadRows } from "@/components/forum/thread-feed";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { LoadingPart } from "@/components/site/skullet";

/**
 * The forum's own layout (ForumListPage) drawn from layout samples, which
 * Skullet measures into its skeleton and never shows: a bar per line and a
 * block per picture and control, so nothing moves when the threads land.
 * The title is real: it is the same on every feed, and on a slow phone it is
 * the largest thing the page draws (#1459).
 */
export default function ForumLoading() {
	return (
		<PageContainer>
			<LoadingPart
				className="lg:hidden"
				id="forum-feeds"
				label="Loading the forum's pages"
				loading
			>
				<ForumFeedSubNav activeCategory={null} activeFeed="overview" />
			</LoadingPart>
			<PageHeader
				actions={<HeaderActions category={null} />}
				description="Discussions, guides, suggestions and announcements."
				title={<HeaderTitle category={null} />}
			/>
			<LoadingPart id="forum-feed" label="Loading the forum" loading wholePage>
				<ForumMobileNav
					activeCategory={null}
					activeFeed="overview"
					categories={SAMPLE_CATEGORIES}
				/>
				<div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[200px_minmax(0,1fr)]">
					<aside className="hidden lg:block lg:self-start">
						<ForumNav
							activeCategory={null}
							activeFeed="overview"
							categories={SAMPLE_CATEGORIES}
						/>
					</aside>
					<section className="min-w-0 space-y-4">
						<div className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2">
							{SAMPLE_PINNED.map((t) => (
								<PinnedThreadCard key={t.id} thread={t} />
							))}
						</div>
						<div className="flex items-center justify-between">
							<h2 className="font-medium text-sm">Overview</h2>
							<LiveBadge />
						</div>
						<ThreadRows threads={SAMPLE_THREADS} />
					</section>
				</div>
			</LoadingPart>
		</PageContainer>
	);
}
