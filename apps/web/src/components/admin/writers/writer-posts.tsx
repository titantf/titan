"use client";

import type { BlogDraftStaffStatus } from "@hype/contracts/blog-drafts";
import { PenLineIcon } from "lucide-react";

import { useStaffQueues } from "@/components/admin/admin-sidebar";
import { FilterBar, FilterChips } from "@/components/admin/kit/controls";
import { EmptyState } from "@/components/admin/kit/surface";
import { useUrlFilters } from "@/components/admin/kit/use-url-filters";
import { InfiniteEnd } from "@/components/site/infinite-list";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";

import { useWriterPosts } from "./queries";
import { WriterPeople } from "./writer-people";
import { DecidedPost, WaitingPost } from "./writer-post-row";

type View = BlogDraftStaffStatus | "writers";
const DEFAULTS = { show: "review" };
const TABS: { label: string; value: View }[] = [
	{ label: "Waiting", value: "review" },
	{ label: "Published", value: "published" },
	{ label: "Not published", value: "rejected" },
	{ label: "Writers", value: "writers" },
];
const EMPTY: Record<BlogDraftStaffStatus, { hint: string; title: string }> = {
	published: {
		hint: "Posts you publish go on the blog and are listed here too.",
		title: "Nothing published yet",
	},
	rejected: {
		hint: "Posts you turn down are listed here with the reason.",
		title: "Nothing turned down",
	},
	review: {
		hint: "Posts that writers send in show up here, the oldest first.",
		title: "No posts to review",
	},
};

function Posts({
	canDecide,
	status,
}: {
	canDecide: boolean;
	status: BlogDraftStaffStatus;
}) {
	const query = useWriterPosts(status);
	const posts = query.data?.pages.flatMap((page) => page.items) ?? [];
	return (
		<QueryState
			empty={<EmptyState {...EMPTY[status]} icon={PenLineIcon} />}
			error={firstLoadError(query)}
			isEmpty={posts.length === 0}
			loading={query.isPending}
			onRetry={query.refetch}
			skeleton={
				<div className="grid gap-3">
					<SkeletonList className="h-28" count={3} />
				</div>
			}
		>
			<div className="space-y-3">
				<ul className="grid grid-cols-1 gap-3">
					{posts.map((post) => (
						<li key={post.id}>
							{status === "review" ? (
								<WaitingPost canDecide={canDecide} post={post} />
							) : (
								<DecidedPost post={post} />
							)}
						</li>
					))}
				</ul>
				<InfiniteEnd
					count={posts.length}
					noun="posts"
					query={query}
					skeletonClassName="h-32 rounded-xl"
				/>
			</div>
		</QueryState>
	);
}

/**
 * /admin/writers: what community writers sent in, what was decided, and who
 * may write. `canDecide` only hides buttons; the server checks the role.
 */
export function WriterPosts({ canDecide }: { canDecide: boolean }) {
	const [{ show }, setFilters] = useUrlFilters(DEFAULTS);
	const view = TABS.find((tab) => tab.value === show)?.value ?? "review";
	const { data: queues } = useStaffQueues();
	const waiting = queues?.writerPosts ?? undefined;
	return (
		<div className="space-y-4">
			<FilterBar>
				<FilterChips
					label="Writer posts"
					onChange={(next) => setFilters({ show: next })}
					options={TABS.map((tab) =>
						tab.value === "review" ? { ...tab, count: waiting } : tab
					)}
					value={view}
				/>
			</FilterBar>
			{view === "writers" ? (
				<WriterPeople canChange={canDecide} />
			) : (
				<Posts canDecide={canDecide} key={view} status={view} />
			)}
		</div>
	);
}
