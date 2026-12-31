"use client";

import type {
	MissionRunItem,
	MissionRunList,
	PlayerRunsSummary,
} from "@hype/contracts/mission-runs";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { useListMemory } from "@hype/ui/hooks/use-list-memory";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";

import {
	InfiniteEnd,
	nextPageParam,
	uniqueItems,
} from "@/components/site/infinite-list";
import { QueryView } from "@/components/site/query-state";
import { MissionRunItems } from "@/components/stats/mission-run-list";
import { StatGrid, StatTile } from "@/components/stats/stat-tile";
import { api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";

import { ProfileRunFilters } from "./profile-run-filters";
import { PROFILE_RUNS, profileRunsQuery } from "./profile-runs-view";

/** Layout only: the rows the skeleton is drawn from. */
const SAMPLE_RUNS: MissionRunItem[] = [1, 2, 3, 4].map((n) => ({
	completedAt: "2026-12-10T12:00:00.000Z",
	id: `sample-run-${n}`,
	mission: {
		id: "mvm_decoy",
		map: "mvm_decoy",
		name: "Doe's Drill",
		tier: "normal",
	},
	mode: "normal",
	players: [
		{ player: null, steamId: "76561198000000101" },
		{ player: null, steamId: "76561198000000102" },
	],
	seconds: 1200,
	stars: 3,
	status: "ranked",
	teamSize: 2,
}));

/** What all their runs come to, whatever the filters are. */
function Summary({ runs }: { runs: PlayerRunsSummary }) {
	const { bestRank, missions, records, stars } = runs;
	return (
		<StatGrid className="sm:grid-cols-4 lg:grid-cols-4 xl:grid-cols-4">
			<StatTile label="Missions finished" value={formatNumber(missions)} />
			<StatTile label="Stars" value={formatNumber(stars)} />
			<StatTile label="Records held" value={formatNumber(records)} />
			<StatTile
				label="Best rank"
				value={bestRank === null ? "None yet" : `#${formatNumber(bestRank)}`}
			/>
		</StatGrid>
	);
}

function NoRuns({ onReset }: { onReset?: () => void }) {
	return (
		<Empty>
			<EmptyHeader>
				<EmptyTitle>
					{onReset ? "No runs match" : "No finished runs yet"}
				</EmptyTitle>
				<EmptyDescription>
					{onReset
						? "No run fits these filters."
						: "MvM missions finished on our servers appear here."}
				</EmptyDescription>
			</EmptyHeader>
			{onReset ? (
				<EmptyContent>
					<Button onClick={onReset} variant="outline">
						Show all runs
					</Button>
				</EmptyContent>
			) : null}
		</Empty>
	);
}

/** The MvM runs a player finished, newest first (#1983). */
export function ProfileRuns({
	runs,
	steamId,
}: {
	/** `null` when it could not be read. */
	runs: PlayerRunsSummary | null;
	steamId: string;
}) {
	const { changed, pending, reset, set, values } = useListMemory(PROFILE_RUNS);
	const asked = profileRunsQuery(values);
	const query = useInfiniteQuery({
		getNextPageParam: (last: MissionRunList) => nextPageParam(last),
		initialPageParam: 1,
		queryFn: ({ pageParam }) =>
			api.get<MissionRunList>(`/api/social/profiles/${steamId}/missions/runs`, {
				...asked,
				page: pageParam,
			}),
		queryKey: ["social", "profile-runs", steamId, asked],
	});
	// The maps to pick stay while another choice loads.
	const [maps, setMaps] = useState<string[]>([]);
	const found = query.data?.pages[0]?.maps;
	if (found && found !== maps) {
		setMaps(found);
	}
	const items = uniqueItems(query.data?.pages, (run) => run.id);
	const played = runs === null || runs.runs > 0;
	return (
		<div className="space-y-4" {...pending}>
			{runs && played ? <Summary runs={runs} /> : null}
			{played || changed ? (
				<ProfileRunFilters
					changed={changed}
					maps={maps}
					onReset={reset}
					set={set}
					view={values}
				/>
			) : null}
			<QueryView
				data={query.data ? items : undefined}
				// Filters kept from another profile don't hide what is not there.
				empty={<NoRuns onReset={changed && played ? reset : undefined} />}
				error={query.error}
				errorTitle="Couldn't load the runs"
				isEmpty={(rows) => rows.length === 0}
				label="Loading runs"
				loading={query.isPending}
				onRetry={() => query.refetch()}
				sample={SAMPLE_RUNS}
			>
				{(rows) => (
					<div className="space-y-3">
						<MissionRunItems runs={rows} />
						<InfiniteEnd count={rows.length} noun="runs" query={query} />
					</div>
				)}
			</QueryView>
		</div>
	);
}
