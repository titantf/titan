"use client";

import type { MyMissionStars } from "@hype/contracts/mission-stars";
import { useQuery } from "@tanstack/react-query";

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

/** The star counts of a mission the viewer got a chest for; `null` when signed out or not read yet. */
export function useMyStarChests(mission: string): readonly number[] | null {
	const items = useMine();
	return items ? (items.find(({ id }) => id === mission)?.paid ?? []) : null;
}
