"use client";

import type { RunningTeamContracts } from "@hype/contracts/team-contracts";
import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api-client";
import { livePoll } from "@/lib/query-policy";

import { TeamContractsBoard } from "./team-contracts-board";

const PATH = "/api/progression/team-contracts";
const QUERY_KEY = ["progression", "team-contracts"] as const;

/**
 * The team contracts running on the servers right now, read again every half
 * minute: they last only a few minutes. `initial` is null when the page could
 * not read them; the browser then tries on its own.
 */
export function TeamContractsNow({
	initial,
}: {
	initial: RunningTeamContracts | null;
}) {
	const { data, isError } = useQuery({
		initialData: initial ?? undefined,
		queryFn: () => api.get<RunningTeamContracts>(PATH),
		queryKey: QUERY_KEY,
		refetchInterval: livePoll(30_000),
		refetchOnWindowFocus: true,
	});
	if (!data) {
		return (
			<p className="text-muted-foreground text-sm" role="status">
				{isError
					? "The running Team Contracts could not be loaded. This page tries again on its own."
					: "Loading the running Team Contracts"}
			</p>
		);
	}
	return <TeamContractsBoard contracts={data.contracts} />;
}
