"use client";

import type {
	WeaponDexMissionsResponse,
	WeaponRobotsResponse,
} from "@hype/contracts/weapons/dex";
import {
	keepPreviousData,
	useInfiniteQuery,
	useQuery,
} from "@tanstack/react-query";

import { nextPageParam } from "@/components/site/infinite-list";
import { api } from "@/lib/api-client";

import { type RobotFilters, robotsApi, robotsQuery } from "./robot-filters";

/** How long a loaded page stays as it is (the API's own cache). */
const FRESH_MS = 60_000;

/**
 * The robots that carry a weapon, endless (#873). `first` is the page that the
 * server read for these filters; without it the old list stays until the new
 * one is here.
 */
export function useWeaponRobots(
	slug: string,
	filters: RobotFilters,
	first: WeaponRobotsResponse | null
) {
	const query = robotsQuery(filters);
	return useInfiniteQuery({
		getNextPageParam: nextPageParam,
		initialData: first
			? { pageParams: [first.page], pages: [first] }
			: undefined,
		initialPageParam: 1,
		placeholderData: keepPreviousData,
		queryFn: ({ pageParam }) =>
			api.get<WeaponRobotsResponse>(robotsApi(slug), {
				...query,
				page: String(pageParam),
			}),
		queryKey: ["weapons", "dex", slug, "robots", query],
		staleTime: FRESH_MS,
	});
}

/** Every map and mission in play, for the two menus. */
export const useWeaponMissions = () =>
	useQuery({
		queryFn: () => api.get<WeaponDexMissionsResponse>("/api/weapons/missions"),
		queryKey: ["weapons", "dex", "missions"],
		staleTime: 5 * FRESH_MS,
	});
