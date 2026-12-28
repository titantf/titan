"use client";

// What the Weapondex reads (#4586). The page brings the list and the viewer's
// own weapons along; these ask again when the server could not.
import type {
	WeaponDexCarriedResponse,
	WeaponDexFoundResponse,
	WeaponDexMissionsResponse,
	WeaponDexResponse,
	WeaponDexRobotsResponse,
} from "@hype/contracts/weapons/dex";
import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api-client";

import { carriedQuery, type WeaponFilters } from "./dex-list";

const KEY = "weapondex";
/** How long an answer is used again before the server is asked anew. */
const FRESH_MS = 5 * 60_000;

export const useWeaponList = (initial?: WeaponDexResponse) =>
	useQuery({
		initialData: initial,
		queryFn: () => api.get<WeaponDexResponse>("/api/weapons"),
		queryKey: [KEY, "list"],
		staleTime: FRESH_MS,
	});

export const useFoundWeapons = (
	signedIn: boolean,
	initial?: WeaponDexFoundResponse
) =>
	useQuery({
		enabled: signedIn,
		initialData: initial,
		queryFn: () => api.get<WeaponDexFoundResponse>("/api/weapons/found"),
		queryKey: [KEY, "found"],
	});

/** The weapons of the robots of the map, mission and robot picked. */
export function useCarriedWeapons(filters: WeaponFilters) {
	const asked = carriedQuery(filters);
	return useQuery({
		enabled: asked !== null,
		queryFn: ({ signal }) =>
			api.get<WeaponDexCarriedResponse>("/api/weapons/carried", asked ?? {}, {
				signal,
			}),
		queryKey: [KEY, "carried", asked],
		staleTime: FRESH_MS,
	});
}

/** The maps and missions in play, once a picker needs them. */
export const useDexMissions = (enabled: boolean) =>
	useQuery({
		enabled,
		queryFn: () => api.get<WeaponDexMissionsResponse>("/api/weapons/missions"),
		queryKey: [KEY, "missions"],
		staleTime: FRESH_MS,
	});

/** Names of robots that have the words typed. */
export const useRobotNames = (q: string, enabled: boolean) =>
	useQuery({
		enabled: enabled && q !== "",
		queryFn: ({ signal }) =>
			api.get<WeaponDexRobotsResponse>(
				"/api/weapons/robots",
				{ q },
				{ signal }
			),
		queryKey: [KEY, "robots", q],
		staleTime: FRESH_MS,
	});
