"use client";

import type { MapFeedbackPage } from "@hype/contracts/maps-admin";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useInfiniteQuery } from "@tanstack/react-query";

import { UserAvatar } from "@/components/core/user-chip";
import {
	InfiniteEnd,
	nextPageParam,
	uniqueItems,
} from "@/components/site/infinite-list";
import { QueryError } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { PlayerLink } from "@/components/social/profile-hover";
import { api } from "@/lib/api-client";

import { Panel, PanelEmpty } from "./panel";

/** Staff: the map's written feedback, newest first. */
export function MapFeedbackList({ name }: { name: string }) {
	const query = useInfiniteQuery({
		getNextPageParam: (last: MapFeedbackPage) => nextPageParam(last),
		initialPageParam: undefined as string | number | undefined,
		queryFn: ({ pageParam }) =>
			api.get<MapFeedbackPage>("/api/servers/admin/maps/feedback", {
				cursor: pageParam,
				map: name,
			}),
		queryKey: ["admin", "map-feedback", name],
	});
	const rows = uniqueItems(query.data?.pages, (row) => row.id);
	return (
		<Panel aside="Only staff see this" id="map-feedback" title="Feedback">
			{query.isPending ? <Skeleton className="h-24 rounded-lg" /> : null}
			{query.isError && rows.length === 0 ? (
				<QueryError error={query.error} onRetry={() => query.refetch()} />
			) : null}
			{query.isSuccess && rows.length === 0 ? (
				<PanelEmpty>
					No feedback yet. Players send it in game with !feedback.
				</PanelEmpty>
			) : null}
			{rows.length > 0 ? (
				<>
					<ul className="space-y-2">
						{rows.map((row) => (
							<li className="rounded-lg bg-muted/40 p-3" key={row.id}>
								<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
									<PlayerLink
										className="flex min-w-0 items-center gap-2 font-medium text-sm hover:underline"
										steamId={row.player.steamId}
									>
										<UserAvatar
											user={{
												avatar: row.player.avatarUrl ?? "",
												name: row.player.name,
												steamId: row.player.steamId,
											}}
										/>
										<span className="truncate">
											{row.player.name || row.player.steamId}
										</span>
									</PlayerLink>
									<span className="text-muted-foreground text-xs">
										{row.server} · <RelativeTime date={row.at} withTitle />
									</span>
								</div>
								<p className="mt-2 whitespace-pre-line break-words text-sm">
									{row.text}
								</p>
							</li>
						))}
					</ul>
					<InfiniteEnd inPanel noun="feedback" query={query} />
				</>
			) : null}
		</Panel>
	);
}
