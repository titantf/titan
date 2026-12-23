"use client";

import { useQuery } from "@tanstack/react-query";

import { PageContainer } from "@/components/site/page-header";

import { LoadError, SkeletonRows } from "../staff-list-parts";
import { BackToMissionPools } from "./back-to-mission-pools";
import { MissionPoolEditor } from "./mission-pool-editor";
import { missionListQuery, missionPoolQuery } from "./mission-queries";

/** One mission pool: loads it with the list of every mission. */
export function MissionPoolPage({
	canEdit,
	id,
}: {
	canEdit: boolean;
	id: string;
}) {
	const pool = useQuery(missionPoolQuery(id));
	const missions = useQuery(missionListQuery);
	const failed = [pool, missions].find((q) => q.error && !q.data);
	if (pool.data && missions.data) {
		return (
			<MissionPoolEditor
				canEdit={canEdit}
				missions={missions.data.items}
				pool={pool.data}
			/>
		);
	}
	return (
		<PageContainer className="space-y-4">
			<BackToMissionPools />
			{failed ? (
				<LoadError
					error={failed.error}
					onRetry={() => failed.refetch()}
					title="Could not load this mission pool"
				/>
			) : (
				<SkeletonRows className="h-24 rounded-xl" count={5} />
			)}
		</PageContainer>
	);
}
