"use client";

import type { MyMissionStars } from "@hype/contracts/mission-stars";
import type { MissionBestStars } from "@hype/contracts/mission-times";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";

/** The viewer's missions; nothing when signed out or not read yet. */
function useMine(): MyMissionStars["items"] | undefined {
	const me = useMe();
	const { data } = useQuery({
		enabled: Boolean(me.data),
		queryFn: () =>
			api.get<MyMissionStars>("/api/stats/leaderboards/missions/mine"),
		queryKey: ["stats", "leaderboards", "missions", "mine"],
		staleTime: 60_000,
	});
	return data?.items;
}

/** The viewer's most stars by mission; `null` when signed out or not read yet. */
export function useMyStars(): ReadonlyMap<string, MissionBestStars> | null {
	const items = useMine();
	return useMemo(
		() => (items ? new Map(items.map(({ id, stars }) => [id, stars])) : null),
		[items]
	);
}

/** The star counts of a mission the viewer got a chest for; `null` as above. */
export function useMyStarChests(mission: string): readonly number[] | null {
	const items = useMine();
	return items ? (items.find(({ id }) => id === mission)?.paid ?? []) : null;
}
