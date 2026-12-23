"use client";

import type {
	ListedMission,
	MissionPool,
	MissionPoolSummary,
	MissionPoolVersion,
	MissionTargetRow,
} from "@hype/contracts/staff-mission-pools";
import {
	type QueryClient,
	queryOptions,
	useQueryClient,
} from "@tanstack/react-query";
import type { Route } from "next";

import { api } from "@/lib/api-client";

export const MISSION_POOLS_API = "/api/servers/admin/mission-pools";
export const MISSION_POOLS_HREF =
	"/admin/servers/mission-pools" satisfies Route;
export const missionPoolHref = (id: string) =>
	`${MISSION_POOLS_HREF}/${id}` as Route;

const KEY = ["servers", "admin", "mission-pools"] as const;

interface Items<T> {
	items: T[];
}

/** Every pool with its places, without its missions. */
export const missionPoolListQuery = queryOptions({
	queryFn: () => api.get<Items<MissionPoolSummary>>(MISSION_POOLS_API),
	queryKey: [...KEY, "list"],
});

/** Every mission the game servers can play: the same for every pool. */
export const missionListQuery = queryOptions({
	queryFn: () => api.get<Items<ListedMission>>("/api/servers/admin/missions"),
	queryKey: [...KEY, "missions"],
	staleTime: 5 * 60_000,
});

/** Every place a pool can play, with the pool it has. */
export const missionTargetsQuery = queryOptions({
	queryFn: () =>
		api.get<Items<MissionTargetRow>>(`${MISSION_POOLS_API}/targets`),
	queryKey: [...KEY, "targets"],
});

export const missionPoolQuery = (id: string) =>
	queryOptions({
		queryFn: () => api.get<MissionPool>(`${MISSION_POOLS_API}/${id}`),
		queryKey: [...KEY, "pool", id],
	});

export const missionVersionsQuery = (id: string) =>
	queryOptions({
		queryFn: () =>
			api.get<Items<MissionPoolVersion>>(`${MISSION_POOLS_API}/${id}/versions`),
		queryKey: [...KEY, "versions", id],
	});

/** Refresh the lists that every change to a pool can alter. */
export async function refreshMissionPools(queryClient: QueryClient) {
	await Promise.all(
		[missionPoolListQuery.queryKey, missionTargetsQuery.queryKey].map(
			(queryKey) => queryClient.invalidateQueries({ queryKey })
		)
	);
}

/** Put a saved pool in the cache and refresh what is derived from it. */
export function useKeepMissionPool(): (pool: MissionPool) => Promise<void> {
	const queryClient = useQueryClient();
	return async (pool) => {
		queryClient.setQueryData(missionPoolQuery(pool.id).queryKey, pool);
		await Promise.all([
			refreshMissionPools(queryClient),
			queryClient.invalidateQueries({
				queryKey: missionVersionsQuery(pool.id).queryKey,
			}),
		]);
	};
}
