"use client";

import type {
	AnticheatDetectionsList,
	AnticheatDetectionView,
} from "@hype/contracts/anticheat-detections";
import { useQuery } from "@tanstack/react-query";

import { StaffTime } from "@/components/admin/kit/staff-time";
import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { api } from "@/lib/api-client";

/**
 * What the anti-cheat saw a player do (#2911), on their staff page or, without
 * a titan.tf account, on the page of their Steam account (#6454).
 */
export function AnticheatPanel({
	player,
}: {
	player: { steamId: string } | { userId: string };
}) {
	const path =
		"userId" in player
			? `/api/admin/users/${player.userId}/anticheat-detections`
			: `/api/admin/anticheat-detections/${player.steamId}`;
	const query = useQuery({
		queryFn: () => api.get<AnticheatDetectionsList>(path),
		queryKey: ["admin", "anticheat-detections", path],
	});
	const { data } = query;
	return (
		<Panel flush>
			<PanelTitle
				className="p-4 md:px-5"
				hint="A detection is not proof, and a bad connection can cause one. Nobody is banned for it."
				title="Anti-cheat detections"
			/>
			<QueryState
				empty={
					<p className="px-4 pb-5 text-muted-foreground text-sm md:px-5">
						No detections in the last 12 months.
					</p>
				}
				error={firstLoadError(query)}
				isEmpty={data?.items.length === 0}
				loading={query.isPending}
				onRetry={query.refetch}
				skeleton={
					<div className="px-2 pb-2 md:px-3 md:pb-3">
						<SkeletonList className="h-16" count={1} />
					</div>
				}
			>
				<ul className="space-y-1.5 px-2 pb-2 md:px-3 md:pb-3">
					{data?.items.map((item) => (
						<li className="rounded-lg bg-tint p-3" key={item.id}>
							<Detections item={item} />
						</li>
					))}
				</ul>
			</QueryState>
		</Panel>
	);
}

function Detections({ item }: { item: AnticheatDetectionView }) {
	return (
		<div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
			<div className="min-w-0 space-y-1">
				<ul>
					{item.kinds.map(({ count, label, lagging }) => (
						<li className="break-words" key={label}>
							{label}: {count}
							{lagging > 0 ? (
								<span className="text-muted-foreground text-sm">
									{` (${lagging === count ? "all" : lagging} with a bad connection)`}
								</span>
							) : null}
						</li>
					))}
				</ul>
				<p className="break-words text-muted-foreground text-xs">
					On {item.server}
					{item.name ? ` as ${item.name}` : null}
				</p>
			</div>
			<div className="text-sm">
				<StaffTime date={item.lastAt} />
			</div>
		</div>
	);
}
