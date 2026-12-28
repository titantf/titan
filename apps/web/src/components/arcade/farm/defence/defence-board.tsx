"use client";

import {
	DEFENCE_BOARD_SIZE,
	type DefenceBoard,
	type DefenceBoardRow,
} from "@hype/contracts/farm-defence";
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

import { PlayerCell } from "@/components/stats/player-cell";
import { useStoredValue } from "@/hooks/use-stored-value";
import { formatNumber } from "@/lib/format";
import { useDefenceBoard } from "./use-defence-board";

const TAB_KEY = "titan-arcade:farm-defence:board";

function Row({ mine, row }: { mine: boolean; row: DefenceBoardRow }) {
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
			<TableCell className="w-20 text-right tabular-nums">
				{formatNumber(row.destroyed)}
			</TableCell>
			<TableCell className="w-16 text-right font-display font-extrabold text-base tabular-nums">
				{row.waves}
			</TableCell>
		</TableRow>
	);
}

/** The top players, and the signed-in player's own row under them when it is
 * not among them. */
function BoardTable({
	board,
	caption,
	empty,
}: {
	board: DefenceBoard;
	caption: string;
	empty: string;
}) {
	const { me, rows } = board;
	if (rows.length === 0) {
		return (
			<p className="rounded-xl bg-tint px-4 py-8 text-center text-muted-foreground text-sm">
				{empty}
			</p>
		);
	}
	const isMine = (row: DefenceBoardRow) =>
		me !== null && row.player.steamId === me.player.steamId;
	return (
		<Table>
			<caption className="sr-only">{caption}</caption>
			<TableHeader>
				<TableRow>
					<TableHead className="text-right">#</TableHead>
					<TableHead>Player</TableHead>
					<TableHead className="text-right">Robots</TableHead>
					<TableHead className="text-right">Waves</TableHead>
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

/**
 * The Farm defence leaderboard: each player's best run of today's challenge
 * and of all time. Waves and robots are the server's replay of the run, never
 * a count a browser sent.
 */
export function DefenceBoardSection() {
	const { data, isError, isPending, isRefetching, refetch } = useDefenceBoard();
	const [stored, setStored] = useStoredValue(TAB_KEY);
	const tab = stored === "allTime" ? "allTime" : "today";
	return (
		<section aria-labelledby="defence-board-title" className="space-y-3">
			<div className="flex flex-wrap items-end justify-between gap-3">
				<div className="space-y-1">
					<h2
						className="font-display font-extrabold text-2xl uppercase leading-none"
						id="defence-board-title"
					>
						Defence leaderboard
					</h2>
					<p className="text-muted-foreground text-sm">
						Top {DEFENCE_BOARD_SIZE} by waves held in one run, then by robots
						destroyed. The server plays every run again before it counts.
					</p>
				</div>
				<Tabs
					onValueChange={(value) => {
						setStored(value === "allTime" ? "allTime" : "today");
					}}
					value={tab}
				>
					<TabsList aria-label="Defence leaderboard">
						<TabsTrigger value="today">Today</TabsTrigger>
						<TabsTrigger value="allTime">All time</TabsTrigger>
					</TabsList>
				</Tabs>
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
				<BoardTable
					board={data[tab]}
					caption={
						tab === "today"
							? `Farm defence, daily challenge ${data.day}`
							: "Farm defence, all time"
					}
					empty={
						tab === "today"
							? "Nobody has held a wave of today's challenge yet. Be the first."
							: "Nobody has held a wave yet. Be the first."
					}
				/>
			) : null}
		</section>
	);
}
