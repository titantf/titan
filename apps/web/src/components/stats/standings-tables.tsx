"use client";

import { playerRegionName } from "@hype/contracts/player-regions";
import type { CountryRow } from "@hype/contracts/stats";
import { useListMemory } from "@hype/ui/hooks/use-list-memory";
import { defineList, oneOf } from "@hype/ui/lib/list-memory";
import type { Route } from "next";
import Link from "next/link";
import { type ReactNode, useMemo } from "react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { Flag } from "@/components/core/flag";
import { Credits } from "@/components/core/num";
import { CountryPodium } from "@/components/leaderboards/podium/board-podiums";
import { FilterChip } from "@/components/site/filter-chip";
import { CAREER_HREF } from "@/config/leaderboard-pages";

import {
	boardHref,
	COUNTRY_RANKINGS,
	type CountryRankBy,
	placeCountries,
} from "./board-scope";
import { type Column, DataTable } from "./data-table";
import { fmt2 } from "./format";
import { PlayerCell } from "./player-cell";
import { statNum } from "./stat-num";

type Placed = CountryRow & { place: number };

const num = (
	id: string,
	header: ReactNode,
	get: (r: Placed) => number,
	format: (v: number) => ReactNode = statNum
): Column<Placed> => ({
	align: "right",
	cell: (r) => format(get(r)),
	header,
	id,
	sort: get,
});

const COLUMNS: Column<Placed>[] = [
	{
		align: "right",
		cell: (r) => <span className="text-muted-foreground">{r.place}</span>,
		className: "w-8",
		fit: "always",
		header: "#",
		id: "place",
		sort: (r) => r.place,
		width: 36,
	},
	{
		// Opens the country's player board (rows without a known code cannot).
		cell: (r) =>
			r.code ? (
				<Link
					className="flex min-w-0 items-center gap-1.5 font-medium hover:underline"
					href={boardHref(CAREER_HREF, { country: r.code }) as Route}
					prefetch={false}
					title={`Players of ${r.name}`}
				>
					<Flag code={r.code} />
					<span className="min-w-0 whitespace-normal">{r.name}</span>
				</Link>
			) : (
				<span className="flex min-w-0 items-center gap-1.5 font-medium">
					<Flag code={r.code} />
					<span className="min-w-0 whitespace-normal">{r.name}</span>
				</span>
			),
		fit: "name",
		header: "Country",
		id: "country",
		sort: (r) => r.name,
	},
	num("players", "Players", (r) => r.players),
	num(
		"score",
		"Total XP",
		(r) => r.score,
		(v) => (
			<b>
				<CurrencyAmount amount={v} currency="xp" />
			</b>
		)
	),
	num(
		"averageScore",
		"Average XP",
		(r) => r.averageScore,
		(v) => <CurrencyAmount amount={Math.round(v)} currency="xp" />
	),
	{
		cell: (r) =>
			r.region ? (
				<span className="text-muted-foreground">
					{playerRegionName(r.region)}
				</span>
			) : (
				<span className="text-muted-foreground">None</span>
			),
		header: "Region",
		id: "region",
		sort: (r) => (r.region ? playerRegionName(r.region) : null),
		width: 140,
	},
	{
		cell: (r) =>
			r.topPlayer ? (
				<span className="flex min-w-0 items-center gap-2">
					<PlayerCell player={r.topPlayer.player} />
					<span className="ms-auto shrink-0 text-muted-foreground text-xs">
						<CurrencyAmount amount={r.topPlayer.score} currency="xp" />
					</span>
				</span>
			) : (
				<span className="text-muted-foreground">None</span>
			),
		className: "max-w-72",
		header: "Top player",
		id: "topPlayer",
		sort: (r) => r.topPlayer?.score ?? null,
		width: 288,
	},
	num("level", "Level", (r) => r.level),
	num(
		"credits",
		"Currency",
		(r) => r.credits,
		(v) => <Credits cents={v} />
	),
	num(
		"gems",
		"Gems",
		(r) => r.gems,
		(v) => <CurrencyAmount amount={v} currency="gems" />
	),
	num("kills", "Kills", (r) => r.kills),
	num("assists", "Assists", (r) => r.assists),
	num("deaths", "Deaths", (r) => r.deaths),
	num("kdr", "KDR", (r) => r.kdr, fmt2),
	num("rounds", "Rounds Won", (r) => r.roundsWon),
	num("contracts", "Contracts completed", (r) => r.contractsCompleted),
	num("kc", "Killing Camp BP", (r) => r.battlepassKillingCamp),
];

/** What the countries are ranked by, kept for the next visit. */
const COUNTRY_LIST = defineList<{ by: CountryRankBy }>("countries", {
	by: oneOf(
		COUNTRY_RANKINGS.map(({ id }) => id),
		"score"
	),
});

/**
 * Countries against each other. "Rank by" re-numbers the countries by total
 * XP, players or average XP (the podium above the table follows it); every
 * column still sorts on its own. A country's name opens the board of its
 * players.
 */
export function CountryStandingsTable({ rows }: { rows: CountryRow[] }) {
	const { pending, set, values } = useListMemory(COUNTRY_LIST);
	const { by } = values;
	const placed = useMemo<Placed[]>(() => placeCountries(rows, by), [rows, by]);
	return (
		<section
			aria-labelledby="country-standings"
			className="space-y-2"
			{...pending}
		>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h2
					className="font-display font-extrabold text-xl uppercase"
					id="country-standings"
				>
					Countries
				</h2>
				{/* biome-ignore lint/a11y/useSemanticElements: a fieldset would bring its own box and legend layout into the row. */}
				<div
					aria-label="Rank countries by"
					className="flex flex-wrap items-center gap-1.5"
					role="group"
				>
					<span aria-hidden className="text-muted-foreground text-xs">
						Rank by
					</span>
					{COUNTRY_RANKINGS.map((ranking) => (
						<FilterChip
							key={ranking.id}
							onClick={() => set({ by: ranking.id })}
							pressed={by === ranking.id}
						>
							{ranking.label}
						</FilterChip>
					))}
				</div>
			</div>
			<CountryPodium by={by} key={by} rows={placed} />
			<DataTable
				caption="Country leaderboard"
				columns={COLUMNS}
				// The same order as by place, with the ranked column in view.
				defaultSort={{ desc: true, id: by }}
				empty="No country has players yet. A country appears once a player with that country on their profile has signed in."
				// A new ranking starts from its own order again.
				key={by}
				name="countries"
				pageSize={100}
				rowKey={(r) => r.code ?? r.name}
				rows={placed}
				search={(r) => r.name}
				searchPlaceholder="Filter countries"
			/>
		</section>
	);
}
