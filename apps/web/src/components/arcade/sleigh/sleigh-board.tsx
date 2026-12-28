"use client";

import {
	SLEIGH_BOARD_SIZE,
	type SleighBoard,
	type SleighBoardRow,
	type SleighChampion,
	type SleighLeaderboard,
} from "@hype/contracts/sleigh";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { Tabs, TabsList, TabsTrigger } from "@hype/ui/components/tabs";
import { cn } from "@hype/ui/lib/utils";
import { TrophyIcon } from "lucide-react";
import { useState } from "react";

import { PlayerCell } from "@/components/stats/player-cell";
import { useStoredValue } from "@/hooks/use-stored-value";
import { formatNumberFull } from "@/lib/format";
import { useSleighBoard } from "./use-sleigh-board";

const TAB_KEY = "titan-arcade:sleigh:board";

function Row({ mine, row }: { mine: boolean; row: SleighBoardRow }) {
	return (
		<TableRow className={cn(mine && "[&>td]:bg-brand/15")}>
			<TableCell className="w-10 text-right text-muted-foreground tabular-nums">
				{row.rank}
			</TableCell>
			<TableCell className="w-full max-w-0">
				<span className="flex min-w-0 items-center gap-2">
					<PlayerCell player={row.player} />
					{mine ? (
						<span className="shrink-0 rounded-full bg-brand px-1.5 py-0.5 font-bold text-[10px] text-brand-foreground uppercase leading-none">
							You
						</span>
					) : null}
				</span>
			</TableCell>
			<TableCell className="hidden w-20 text-right tabular-nums sm:table-cell">
				{formatNumberFull(row.delivered)}
			</TableCell>
			<TableCell className="w-24 text-right font-display font-extrabold text-base tabular-nums">
				{formatNumberFull(row.score)}
			</TableCell>
		</TableRow>
	);
}

/** The best runs, and the signed-in player's own under them when it is not
 * among them. */
function BoardTable({
	board: { me, rows },
	caption,
	empty,
}: {
	board: SleighBoard;
	caption: string;
	empty: string;
}) {
	if (rows.length === 0) {
		return (
			<p className="rounded-xl bg-tint px-4 py-8 text-center text-muted-foreground text-sm">
				{empty}
			</p>
		);
	}
	const isMine = (row: SleighBoardRow) =>
		me !== null && row.player.steamId === me.player.steamId;
	return (
		<Table>
			<caption className="sr-only">{caption}</caption>
			<TableHeader>
				<TableRow>
					<TableHead className="text-right">#</TableHead>
					<TableHead>Player</TableHead>
					<TableHead className="hidden text-right sm:table-cell">
						Delivered
					</TableHead>
					<TableHead className="text-right">Points</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{rows.map((row) => (
					<Row key={row.player.steamId} mine={isMine(row)} row={row} />
				))}
				{me && !rows.some(isMine) ? <Row mine row={me} /> : null}
			</TableBody>
		</Table>
	);
}

/** The winner of every December that is over. */
function Champions({ champions }: { champions: readonly SleighChampion[] }) {
	return champions.length > 0 ? (
		<div className="space-y-2">
			<h3 className="font-bold">Champions</h3>
			<ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
				{champions.map(({ player, score, year }) => (
					<li
						className="flex items-center gap-3 rounded-xl bg-tint px-3 py-2.5"
						key={year}
					>
						<TrophyIcon aria-hidden className="size-5 shrink-0 text-warning" />
						<span className="font-display font-extrabold">{year}</span>
						<span className="min-w-0 flex-1">
							<PlayerCell player={player} />
						</span>
						<span className="text-sm tabular-nums">
							{formatNumberFull(score)}
						</span>
					</li>
				))}
			</ul>
		</div>
	) : null;
}

/** The Decembers to look at, once there is more than one. */
function Years({
	data: { year, years },
	onYear,
}: {
	data: SleighLeaderboard;
	onYear: (year: number) => void;
}) {
	return years.length > 1 ? (
		<Tabs onValueChange={(value) => onYear(Number(value))} value={String(year)}>
			<TabsList aria-label="December of">
				{years.map((each) => (
					<TabsTrigger key={each} value={String(each)}>
						{each}
					</TabsTrigger>
				))}
			</TabsList>
		</Tabs>
	) : null;
}

function Boards({
	data,
	tab,
}: {
	data: SleighLeaderboard;
	tab: "season" | "today";
}) {
	const today = tab === "today" ? data.today : null;
	return (
		<BoardTable
			board={today ?? data.season}
			caption={
				today
					? "Smissmas Sleigh Run, today's route"
					: `Smissmas Sleigh Run, December ${data.year}`
			}
			empty={
				today
					? "Nobody has flown today's route yet. Be the first."
					: `Nobody flew in December ${data.year}.`
			}
		/>
	);
}

/**
 * The leaderboards: each player's best run on today's route and of a whole
 * December. Out of season only the Decembers are left. Points are the
 * server's own count of the run, never one a browser sent.
 */
export function SleighBoardSection() {
	const [year, setYear] = useState<number | null>(null);
	const { data, isError, isPending, isRefetching, refetch } =
		useSleighBoard(year);
	const [stored, setStored] = useStoredValue(TAB_KEY);
	const tab = stored === "season" ? "season" : "today";
	return (
		<section aria-labelledby="sleigh-board-title" className="space-y-3">
			<div className="flex flex-wrap items-end justify-between gap-3">
				<div className="space-y-1">
					<h2
						className="font-display font-extrabold text-2xl uppercase leading-none"
						id="sleigh-board-title"
					>
						{data && !data.today
							? `Leaderboard of December ${data.year}`
							: "Leaderboard"}
					</h2>
					<p className="text-muted-foreground text-sm">
						Top {SLEIGH_BOARD_SIZE} by points in one run. The server flies every
						run again before it counts.
					</p>
				</div>
				<div className="flex flex-wrap gap-2">
					{data ? <Years data={data} onYear={setYear} /> : null}
					{data?.today ? (
						<Tabs
							onValueChange={(value) =>
								setStored(value === "season" ? "season" : "today")
							}
							value={tab}
						>
							<TabsList aria-label="Leaderboard">
								<TabsTrigger value="today">Today</TabsTrigger>
								<TabsTrigger value="season">December</TabsTrigger>
							</TabsList>
						</Tabs>
					) : null}
				</div>
			</div>
			{isPending ? (
				<div aria-busy className="space-y-2" role="status">
					<span className="sr-only">Loading the leaderboard</span>
					{[0, 1, 2, 3, 4].map((i) => (
						<Skeleton className="h-9 w-full" key={i} />
					))}
				</div>
			) : null}
			{isError && !data ? (
				<div className="flex flex-wrap items-center gap-3 rounded-xl bg-tint px-4 py-6 text-sm">
					<p className="text-muted-foreground">
						The leaderboard could not be loaded.
					</p>
					<Button
						disabled={isRefetching}
						onClick={() => {
							refetch().catch(() => undefined);
						}}
						size="sm"
						variant="outline"
					>
						Try again
					</Button>
				</div>
			) : null}
			{data ? (
				<>
					<Boards data={data} tab={tab} />
					<Champions champions={data.champions} />
				</>
			) : null}
		</section>
	);
}
