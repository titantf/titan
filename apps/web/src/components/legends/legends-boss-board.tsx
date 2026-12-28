"use client";

import type {
	LegendBoard,
	LegendBoardSort,
	LegendSortOrder,
} from "@hype/contracts/legends-stats";
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import Link from "next/link";
import { useRef } from "react";

import { Num } from "@/components/core/num";
import { nextPageParam, uniqueItems } from "@/components/site/infinite-list";
import { profileHref } from "@/components/site/user-chip";
import { useNearEnd } from "@/components/updates/use-near-end";
import { api } from "@/lib/api-client";
import { retryUpTo } from "@/lib/query-policy";

import type { BossState } from "./legends-boss-url";
import { LegendsHuntTime } from "./legends-hunt-time";
import { LegendsLoadFailed } from "./legends-load-failed";

/** Players read at a time. */
const BOSS_BOARD_PAGE = 25;

const COLUMNS: readonly { label: string; sort: LegendBoardSort }[] = [
	{ label: "Damage", sort: "damage" },
	{ label: "Kills", sort: "kills" },
	{ label: "Assists", sort: "assists" },
	{ label: "Übers", sort: "ubers" },
	{ label: "Robot kills", sort: "legendKills" },
	{ label: "Last hit", sort: "lastAt" },
];

function percent(share: number): string {
	return `${Math.round(share * 1000) / 10}%`;
}

function SortHead({
	active,
	label,
	onSort,
	order,
}: {
	active: boolean;
	label: string;
	onSort: () => void;
	order: LegendSortOrder;
}) {
	const Icon = order === "asc" ? ArrowUpIcon : ArrowDownIcon;
	let ariaSort: "ascending" | "descending" | undefined;
	if (active) {
		ariaSort = order === "asc" ? "ascending" : "descending";
	}
	return (
		<th aria-sort={ariaSort} scope="col">
			<button className="rotl-boss-sort" onClick={onSort} type="button">
				{label}
				{active ? <Icon aria-hidden="true" className="size-3.5" /> : null}
			</button>
		</th>
	);
}

/** The end of the board: the next players load as it nears the view. */
function BoardEnd({
	canLoad,
	failed,
	load,
	loading,
}: {
	canLoad: boolean;
	failed: boolean;
	load: () => unknown;
	loading: boolean;
}) {
	const end = useRef<HTMLDivElement>(null);
	useNearEnd(end, canLoad && !(failed || loading), load);
	return (
		<div className="rotl-boss-more" ref={end}>
			{failed ? <p role="alert">The next players did not load.</p> : null}
			{canLoad ? (
				<button
					className="rotl-boss-chip"
					disabled={loading}
					onClick={() => load()}
					type="button"
				>
					{loading ? "Loading more players" : "Load more players"}
				</button>
			) : null}
		</div>
	);
}

/**
 * The legend's full leaderboard (GET /api/legends/stats/:slot/players),
 * sorted by any column; the rank is always by damage. It scrolls in its own
 * box and keeps loading (#873), so what stands below it stays in reach.
 */
export function BossBoard({
	order,
	set,
	slot,
	sort,
}: {
	order: LegendSortOrder;
	set: (next: Partial<BossState>) => void;
	slot: number;
	sort: LegendBoardSort;
}) {
	const query = useInfiniteQuery({
		getNextPageParam: (last: LegendBoard) => nextPageParam(last),
		initialPageParam: 1,
		placeholderData: keepPreviousData,
		queryFn: ({ pageParam }) =>
			api.get<LegendBoard>(`/api/legends/stats/${slot}/players`, {
				limit: BOSS_BOARD_PAGE,
				order,
				page: pageParam,
				sort,
			}),
		queryKey: ["legends", "stats", slot, "players", sort, order],
		retry: retryUpTo(1),
	});
	const { data } = query;
	if (query.isError && !data) {
		return <LegendsLoadFailed onRetry={query.refetch} what="leaderboard" />;
	}
	if (!data) {
		return <div aria-busy="true" className="rotl-boss-wait" />;
	}
	const onSort = (next: LegendBoardSort) =>
		set({
			order: next === sort && order === "desc" ? "asc" : "desc",
			sort: next,
		});
	const rows = uniqueItems(
		data.pages,
		(row) => row.player.steamId ?? `${row.rank}-${row.firstAt}`
	);
	return (
		<div className="rotl-boss-board" key={`${slot}-${sort}-${order}`}>
			<div className="rotl-boss-scroll scroll-fade-x">
				<table className="rotl-boss-table">
					<thead>
						<tr>
							<th scope="col">#</th>
							<th scope="col">Player</th>
							{COLUMNS.map((c) => (
								<SortHead
									active={c.sort === sort}
									key={c.sort}
									label={c.label}
									onSort={() => onSort(c.sort)}
									order={order}
								/>
							))}
						</tr>
					</thead>
					<tbody>
						{rows.map((row) => {
							const href = profileHref(row.player.steamId);
							return (
								<tr key={`${row.rank}-${row.player.steamId ?? row.firstAt}`}>
									<td className="rotl-boss-rank">{row.rank}</td>
									<td className="rotl-boss-player">
										{href ? (
											<Link href={href}>{row.player.name}</Link>
										) : (
											row.player.name
										)}
									</td>
									<td>
										<Num value={row.damage} />
										<small>{percent(row.share)}</small>
									</td>
									<td>
										<Num value={row.kills} />
									</td>
									<td>
										<Num value={row.assists} />
									</td>
									<td>
										<Num value={row.ubers} />
									</td>
									<td>
										<Num value={row.legendKills} />
									</td>
									<td>
										<LegendsHuntTime value={row.lastAt} />
									</td>
								</tr>
							);
						})}
					</tbody>
				</table>
			</div>
			<BoardEnd
				canLoad={query.hasNextPage}
				failed={query.isFetchNextPageError}
				load={query.fetchNextPage}
				loading={query.isFetchingNextPage}
			/>
		</div>
	);
}
