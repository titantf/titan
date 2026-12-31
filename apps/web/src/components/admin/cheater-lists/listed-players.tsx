"use client";

import type {
	ListedPlayer,
	ListedPlayersResponse,
} from "@hype/contracts/cheater-lists";
import { useQuery } from "@tanstack/react-query";
import { ScanEyeIcon } from "lucide-react";

import { Person } from "@/components/admin/kit/person";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { EmptyState, Panel, StatTile } from "@/components/admin/kit/surface";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";

import { ListLink, listYear } from "./list-link";

function Counts({ counts }: Pick<ListedPlayersResponse, "counts">) {
	return (
		<div className="grid grid-cols-2 gap-3 md:grid-cols-4">
			<StatTile label="Players on a list" value={counts.listed} />
			<StatTile
				hint={`of ${counts.playersLately.toLocaleString("en")} players`}
				label="Played in 30 days"
				value={counts.listedLately}
			/>
			<StatTile
				hint="played in 30 days"
				label="On both lists"
				value={counts.listedLatelyOnAll}
			/>
			<StatTile label="Banned here now" value={counts.listedBanned} />
		</div>
	);
}

function Sources({ lists }: Pick<ListedPlayersResponse, "lists">) {
	return (
		<ul className="space-y-1 text-muted-foreground text-sm">
			{lists.map(({ entries, id }) => (
				<li key={id}>
					<ListLink id={id} />
					{entries === null
						? ": can't be read now, so players only on it are missing here."
						: `: ${entries.toLocaleString("en")} cheaters, last updated ${listYear(id)}.`}
				</li>
			))}
		</ul>
	);
}

function PlayerRow({ player }: { player: ListedPlayer }) {
	return (
		<li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg bg-tint p-3">
			<Person
				avatar={player.avatar}
				id={player.id}
				name={player.name}
				steamId={player.steamId}
				sub={
					player.lastPlayedAt ? (
						<>
							Played <RelativeTime date={player.lastPlayedAt} withTitle />
						</>
					) : (
						"Never played here"
					)
				}
			/>
			<div className="flex flex-wrap items-center gap-2">
				{player.banned ? <StatusPill tone="bad">Banned</StatusPill> : null}
				<StatusPill tone={player.lists.length > 1 ? "wait" : "neutral"}>
					{player.lists.length > 1 ? "On both lists" : "On one list"}
				</StatusPill>
			</div>
		</li>
	);
}

/** Everyone here on a public cheater list (#2907), who played last first. */
export function ListedPlayers() {
	const query = useQuery({
		queryFn: () => api.get<ListedPlayersResponse>("/api/admin/cheater-lists"),
		queryKey: ["admin", "cheater-lists"],
	});
	const { data } = query;
	return (
		<QueryState
			empty={null}
			error={firstLoadError(query)}
			isEmpty={false}
			loading={query.isPending}
			onRetry={query.refetch}
			skeleton={<SkeletonList className="h-16" count={5} />}
		>
			{data ? (
				<div className="space-y-5">
					<Counts counts={data.counts} />
					<Sources lists={data.lists} />
					{data.items.length === 0 ? (
						<EmptyState icon={ScanEyeIcon} title="Nobody here is on a list" />
					) : (
						<Panel flush>
							<ul className="space-y-1.5 p-2 md:p-3">
								{data.items.map((player) => (
									<PlayerRow key={player.id} player={player} />
								))}
							</ul>
						</Panel>
					)}
					{data.counts.listed > data.items.length ? (
						<p className="text-muted-foreground text-sm">
							Only the {data.items.length} who played last are shown.
						</p>
					) : null}
				</div>
			) : null}
		</QueryState>
	);
}
