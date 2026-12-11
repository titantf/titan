"use client";

import type { ClimbBoard, ClimbBoardRow } from "@hype/contracts/climb";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { cn } from "@hype/ui/lib/utils";

import { ClassIcon } from "@/components/servers/player-faces";
import { PlayerCell } from "@/components/stats/player-cell";
import { classTitle } from "@/components/tf2/classes";

function Row({ mine, row }: { mine: boolean; row: ClimbBoardRow }) {
	return (
		<TableRow className={cn(mine && "[&>td]:bg-brand/15")}>
			<TableCell className="text-muted-foreground w-10 text-right tabular-nums">
				{row.rank}
			</TableCell>
			<TableCell className="max-w-0">
				<span className="flex min-w-0 items-center gap-2">
					<PlayerCell player={row.player} />
					{mine ? (
						<span className="bg-brand text-brand-foreground shrink-0 rounded-full px-1.5 py-0.5 text-[10px] leading-none font-bold uppercase">
							You
						</span>
					) : null}
				</span>
			</TableCell>
			<TableCell className="w-12 sm:w-32">
				<span className="flex items-center gap-2" title={classTitle(row.cls)}>
					<ClassIcon className="size-6 shrink-0" tfClass={row.cls} />
					<span className="sr-only sm:not-sr-only">{classTitle(row.cls)}</span>
				</span>
			</TableCell>
			<TableCell className="font-display w-16 text-right text-base font-extrabold tabular-nums">
				{row.floor}
			</TableCell>
		</TableRow>
	);
}

/**
 * One Climb board: rank, the player's chip, the class he climbed as (TF2's
 * emblem) and the floor. The signed-in player's own row is marked, and
 * shown under the top rows when it is not among them.
 */
export function BoardTable({
	board,
	caption,
	empty,
}: {
	board: ClimbBoard;
	caption: string;
	empty: string;
}) {
	const { me } = board;
	const inTop =
		me !== null &&
		board.rows.some((r) => r.player.steamId === me.player.steamId);
	if (board.rows.length === 0) {
		return (
			<p className="text-muted-foreground rounded-xl border border-dashed px-4 py-8 text-center text-sm">
				{empty}
			</p>
		);
	}
	return (
		<Table>
			<caption className="sr-only">{caption}</caption>
			<TableHeader>
				<TableRow>
					<TableHead className="text-right">#</TableHead>
					<TableHead>Player</TableHead>
					<TableHead>Class</TableHead>
					<TableHead className="text-right">Floor</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{board.rows.map((row) => (
					<Row
						key={row.player.steamId}
						mine={me !== null && row.player.steamId === me.player.steamId}
						row={row}
					/>
				))}
				{me && !inTop ? <Row mine row={me} /> : null}
			</TableBody>
		</Table>
	);
}
