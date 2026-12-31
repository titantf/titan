"use client";

import type { ArcadeOverview } from "@hype/contracts/arcade-overview";
import { useQuery } from "@tanstack/react-query";
import { createContext, type ReactNode, use } from "react";

import { api } from "@/lib/api-client";
import { livePoll } from "@/lib/query-policy";
import { serverAhead } from "@/lib/server-clock";

import { overviewPoll } from "./overview-poll";

interface OverviewState {
	failed: boolean;
	overview: ArcadeOverview | undefined;
}

const OverviewContext = createContext<OverviewState>({
	failed: false,
	overview: undefined,
});

export const useArcadeOverview = () => use(OverviewContext);

/** One request for the live status of every card, repeated while it is open. */
export function ArcadeOverviewProvider({
	children,
	initial,
}: {
	children: ReactNode;
	/** What the server read for this page; null when that failed. */
	initial: ArcadeOverview | null;
}) {
	const { data, isError } = useQuery<ArcadeOverview>({
		initialData: initial ?? undefined,
		queryFn: () => api.get<ArcadeOverview>("/api/casino/overview"),
		queryKey: ["arcade", "overview"],
		refetchInterval: livePoll(
			(overview) => overviewPoll(overview, Date.now() + serverAhead()),
			{ paced: true }
		),
		// Coming back to the page must not show the numbers of the last visit.
		refetchOnMount: "always",
		retry: false,
	});
	return (
		<OverviewContext value={{ failed: isError, overview: data }}>
			{children}
		</OverviewContext>
	);
}
