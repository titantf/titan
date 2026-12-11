"use client";

import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { useInfiniteQuery } from "@tanstack/react-query";

import { QueryView } from "@/components/site/query-state";
import { api } from "@/lib/api-client";

import { SAMPLE_THREADS } from "./social-samples";
import { ThreadCard } from "./thread-card";
import type { ThreadCard as ThreadCardT } from "./types";

interface ThreadPage {
	items: ThreadCardT[];
	page: number;
	pages: number;
}

/** profiles.php Forum tab (load_user_threads.php), 15 per page. */
export function ProfileThreads({ steamId }: { steamId: string }) {
	const threads = useInfiniteQuery({
		getNextPageParam: (last: ThreadPage) =>
			last.page < last.pages ? last.page + 1 : undefined,
		initialPageParam: 1,
		queryFn: ({ pageParam }) =>
			api.get<ThreadPage>(`/api/social/profiles/${steamId}/threads`, {
				limit: 15,
				page: pageParam,
			}),
		queryKey: ["social", "profile-threads", steamId],
	});
	const items = threads.data?.pages.flatMap((p) => p.items) ?? [];
	return (
		<QueryView
			data={threads.data ? items : undefined}
			empty={
				<Empty className="border border-dashed">
					<EmptyHeader>
						<EmptyTitle>No threads found</EmptyTitle>
						<EmptyDescription>
							This player has not started any forum threads.
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			}
			error={threads.error}
			errorTitle="Couldn't load threads"
			isEmpty={(rows) => rows.length === 0}
			label="Loading threads"
			loading={threads.isPending}
			onRetry={() => threads.refetch()}
			sample={SAMPLE_THREADS}
		>
			{(rows) => (
				<div className="space-y-3">
					{rows.map((t) => (
						<ThreadCard key={t.id} thread={t} />
					))}
					{threads.hasNextPage ? (
						<Button
							className="w-full"
							disabled={threads.isFetchingNextPage}
							onClick={() => threads.fetchNextPage()}
							variant="outline"
						>
							Load more
						</Button>
					) : (
						<p className="text-muted-foreground text-center text-xs">
							No more threads found.
						</p>
					)}
				</div>
			)}
		</QueryView>
	);
}
