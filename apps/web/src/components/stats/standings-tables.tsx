"use client";

import { playerRegionName } from "@hype/contracts/player-regions";
import type { CountryRow } from "@hype/contracts/stats";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { useMemo, useState } from "react";
import type { CountryRankBy } from "./board-scope";
import { boardHref, COUNTRY_RANKINGS, placeCountries } from "./board-scope";
import type { Column } from "./data-table";
import { DataTable } from "./data-table";
import { flagEmoji, fmt, fmt2 } from "./format";
import { PlayerCell } from "./player-cell";

type Placed = CountryRow & { place: number };

const num = (
	id: string,
	header: ReactNode,
	get: (r: Placed) => number,
	format: (v: number) => ReactNode = fmt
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
		header: "#",
		id: "place",
		sort: (r) => r.place,
	},
	{
		// Opens the country's player board (rows without a known code cannot).
		cell: (r) =>
			r.code ? (
				<Link
					className="inline-flex items-center gap-1.5 font-medium hover:underline"
					href={boardHref("/leaderboards", { country: r.code }) as Route}
					prefetch={false}
					title={`Players of ${r.name}`}
				>
					<span aria-hidden>{flagEmoji(r.code)}</span>
					{r.name}
				</Link>
			) : (
				<span className="inline-flex items-center gap-1.5 font-medium">
					<span aria-hidden>{flagEmoji(r.code)}</span>
					{r.name}
				</span>
			),
		header: "Country",
		id: "country",
		sort: (r) => r.name,
	},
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
	},
	num("players", "Players", (r) => r.players),
	num(
		"score",
		"Total XP",
		(r) => r.score,
		(v) => <b>{fmt(v)}</b>
	),
	num("averageScore", "Average XP", (r) => r.averageScore),
	{
		cell: (r) =>
			r.topPlayer ? (
				<span className="flex min-w-0 items-center gap-2">
					<PlayerCell player={r.topPlayer.player} />
					<span className="text-muted-foreground shrink-0 text-xs">
						{fmt(r.topPlayer.score)} XP
					</span>
				</span>
			) : (
				<span className="text-muted-foreground">None</span>
			),
		className: "max-w-72",
		header: "Top player",
		id: "topPlayer",
		sort: (r) => r.topPlayer?.score ?? null,
	},
	num("level", "Level", (r) => r.level),
	num(
		"credits",
		"Currency",
		(r) => r.credits,
		(v) => fmt2(v / 100)
	),
	num("gems", "Gems", (r) => r.gems),
	num("kills", "Kills", (r) => r.kills),
	num("assists", "Assists", (r) => r.assists),
	num("deaths", "Deaths", (r) => r.deaths),
	num("kdr", "KDR", (r) => r.kdr, fmt2),
	num("rounds", "Rounds Won", (r) => r.roundsWon),
	num("quests", "Quests", (r) => r.questsCompleted),
	num("kc", "Killing Camp BP", (r) => r.battlepassKillingCamp),
];

/**
 * Countries against each other. "Rank by" re-numbers the countries by total
 * XP, players or average XP; every column still sorts on its own. A country's
 * name opens the board of its players.
 */
export function CountryStandingsTable({ rows }: { rows: CountryRow[] }) {
	const [by, setBy] = useState<CountryRankBy>("score");
	const placed = useMemo<Placed[]>(() => placeCountries(rows, by), [rows, by]);
	return (
		<section aria-labelledby="country-standings" className="space-y-2">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h2
					className="font-display text-xl font-extrabold uppercase"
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
						<button
							aria-pressed={by === ranking.id}
							className={cn(
								"focus-visible:ring-ring focus-visible:ring-offset-background inline-flex h-8 items-center gap-1 rounded-full px-3 text-[13px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
								by === ranking.id
									? "bg-brand text-brand-foreground font-semibold"
									: "bg-tint text-foreground hover:bg-tint-strong"
							)}
							key={ranking.id}
							onClick={() => setBy(ranking.id)}
							type="button"
						>
							{by === ranking.id ? (
								<CheckIcon aria-hidden className="size-3.5" />
							) : null}
							{ranking.label}
						</button>
					))}
				</div>
			</div>
			<DataTable
				caption="Country leaderboard"
				columns={COLUMNS}
				defaultSort={{ id: "place" }}
				empty="No country has players yet. A country appears once a player with that country on their profile has signed in."
				// A new ranking starts from its own order again.
				key={by}
				pageSize={100}
				rowKey={(r) => r.code ?? r.name}
				rows={placed}
				search={(r) => r.name}
				searchPlaceholder="Filter countries"
			/>
		</section>
	);
}
