"use client";

import { useQuery } from "@tanstack/react-query";
import { ImageIcon, ImageOffIcon } from "lucide-react";

import { useStaffQueues } from "@/components/admin/admin-sidebar";
import { FilterBar, FilterChips } from "@/components/admin/kit/controls";
import { EmptyState } from "@/components/admin/kit/surface";
import {
	type FilterMemory,
	useNothingHidden,
	useUrlFilters,
} from "@/components/admin/kit/use-url-filters";
import { submissionsStatusQuery } from "@/components/gallery/submit/submissions";
import { InfiniteEnd } from "@/components/site/infinite-list";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";

import { BannedPlayers, DecidedList } from "./decided-list";
import { type ScreenshotTab, useScreenshots } from "./queries";
import { ReviewDesk } from "./review-desk";

type View = ScreenshotTab | "banned";
const DEFAULTS = { show: "pending" };
const TABS: { label: string; value: View }[] = [
	{ label: "Pending", value: "pending" },
	{ label: "Accepted", value: "accepted" },
	{ label: "Not accepted", value: "rejected" },
	{ label: "Banned players", value: "banned" },
];
const EMPTY: Record<ScreenshotTab, { hint: string; title: string }> = {
	accepted: {
		hint: "What you accept goes on the We Are Titan wall or in the map's gallery. It is listed here too.",
		title: "Nothing accepted yet",
	},
	pending: {
		hint: "New screenshots and videos from players show up here, the oldest first.",
		title: "Nothing to review",
	},
	rejected: {
		hint: "What you turn down is listed here with the reason. The files are deleted.",
		title: "Nothing turned down yet",
	},
};

function Shots({
	memory,
	tab,
	waiting,
}: {
	memory: FilterMemory;
	tab: ScreenshotTab;
	/** How many still wait for an answer. */
	waiting: number;
}) {
	const query = useScreenshots(tab);
	const shots = query.data?.pages.flatMap((page) => page.items) ?? [];
	useNothingHidden(
		memory,
		waiting > 0 && query.isSuccess && shots.length === 0
	);
	return (
		<QueryState
			empty={<EmptyState {...EMPTY[tab]} icon={ImageIcon} />}
			error={firstLoadError(query)}
			isEmpty={shots.length === 0}
			loading={query.isPending}
			onRetry={query.refetch}
			skeleton={
				<SkeletonList
					className={tab === "pending" ? "h-96" : "h-32"}
					count={tab === "pending" ? 1 : 3}
				/>
			}
		>
			{tab === "pending" ? (
				<ReviewDesk
					hasMore={query.hasNextPage}
					loadingMore={query.isFetchingNextPage}
					onMore={() => query.fetchNextPage()}
					shots={shots}
				/>
			) : (
				<div className="space-y-3">
					<DecidedList shots={shots} />
					<InfiniteEnd
						count={shots.length}
						noun="submissions"
						query={query}
						skeletonClassName="h-32 rounded-xl"
					/>
				</div>
			)}
		</QueryState>
	);
}

/** /admin/gallery: what players sent in, what was decided, who may not send. */
export function ScreenshotQueue() {
	const [{ show }, setFilters, memory] = useUrlFilters(DEFAULTS);
	const view = TABS.find((tab) => tab.value === show)?.value ?? "pending";
	const { data: queues } = useStaffQueues();
	const { data: status } = useQuery(submissionsStatusQuery);
	const waiting = queues?.gallerySubmissions ?? undefined;
	if (status && !status.open) {
		return (
			<EmptyState
				hint="This server has no storage for them yet, so the We Are Titan page sends players to Discord. The queue opens here once storage is set up."
				icon={ImageOffIcon}
				title="Players can't send screenshots yet"
			/>
		);
	}
	return (
		<div className="space-y-4">
			<FilterBar>
				<FilterChips
					label="Screenshots"
					onChange={(next) => setFilters({ show: next })}
					options={TABS.map((tab) =>
						tab.value === "pending" ? { ...tab, count: waiting } : tab
					)}
					value={view}
				/>
			</FilterBar>
			{view === "banned" ? (
				<BannedPlayers />
			) : (
				<Shots key={view} memory={memory} tab={view} waiting={waiting ?? 0} />
			)}
		</div>
	);
}
