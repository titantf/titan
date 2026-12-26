import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

import { LevelNum, Num } from "@/components/core/num";
import { GuildEst } from "@/components/guilds/guild-est";

import { GuildName, Moved } from "../parts";
import type { BoardRow } from "../types";

// Two grids, written out so Tailwind sees them: the all time board (since,
// members, hours, XP) and the weekly one (moved, counted, level, points).
// "Since" waits for lg: on a tablet it left the guild names no room.
const TOTALS_GRID =
	"grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-x-2.5 px-2 sm:grid-cols-[2.5rem_minmax(0,1fr)_4.5rem_4.5rem_6rem] sm:gap-x-3 sm:px-3 lg:grid-cols-[2.5rem_minmax(0,1fr)_6rem_5.5rem_5.5rem_7rem]";
const WEEK_GRID =
	"grid grid-cols-[2rem_1.75rem_minmax(0,1fr)_auto] items-center gap-x-2 px-2 sm:grid-cols-[2.5rem_2.25rem_minmax(0,1fr)_5.5rem_4rem_5.5rem] sm:gap-x-3 sm:px-3";

const SIDE = "text-right text-muted-foreground text-xs tabular-nums";

const hoursOf = (row: BoardRow): number => Math.round(row.hours ?? 0);

/** The middle columns of the all time board. */
function TotalsCells({ row }: { row: BoardRow }) {
	return (
		<>
			<span className={cn(SIDE, "whitespace-nowrap max-lg:hidden")}>
				<GuildEst createdAt={row.createdAt} short />
			</span>
			<span className={cn(SIDE, "max-sm:hidden")}>
				{row.memberCount} of {row.seats}
			</span>
			<span className={cn(SIDE, "max-sm:hidden")}>
				<Num value={hoursOf(row)} /> h
			</span>
		</>
	);
}

/** The middle columns of a weekly board. */
function WeekCells({ row }: { row: BoardRow }) {
	return (
		<>
			<span className={cn(SIDE, "max-sm:hidden")}>
				{row.counted === undefined
					? row.memberCount
					: `${row.counted} of ${row.memberCount}`}
			</span>
			<span className={cn(SIDE, "max-sm:hidden")}>
				{row.level === undefined ? null : (
					<>
						Lv <LevelNum value={row.level} />
					</>
				)}
			</span>
		</>
	);
}

function Row({
	href,
	mine,
	row,
	showOpen,
	weekly,
}: {
	href: string;
	mine: boolean;
	row: BoardRow;
	showOpen: boolean;
	weekly: boolean;
}) {
	return (
		<li>
			<Link
				className={cn(
					weekly ? WEEK_GRID : TOTALS_GRID,
					"rounded-lg py-2 text-sm hover:bg-tint",
					mine && "bg-tint-strong hover:bg-tint-strong"
				)}
				href={href as Route}
				prefetch={false}
			>
				<span className="text-right font-semibold text-muted-foreground tabular-nums">
					{row.position ?? "-"}
				</span>
				{weekly && row.position !== null ? (
					<Moved
						position={row.position}
						yesterday={row.positionYesterday ?? null}
					/>
				) : null}
				<span className="min-w-0">
					{/* "Open" goes under a name that has no room beside it, in line with the tag. */}
					<span className="flex min-w-0 flex-wrap items-center gap-x-2 pl-7">
						<GuildName className="-ml-7" flag={row.guild} />
						{mine ? (
							<span className="shrink-0 text-muted-foreground text-xs">
								yours
							</span>
						) : null}
						{showOpen && row.joinMode === "open" ? (
							<span className="shrink-0 rounded bg-success/15 px-1 font-semibold text-[11px] text-success uppercase leading-4">
								Open
							</span>
						) : null}
					</span>
					{weekly ? null : (
						<span className="mt-0.5 block pl-7 text-muted-foreground text-xs tabular-nums sm:hidden">
							{row.memberCount} of {row.seats} members ·{" "}
							<Num value={hoursOf(row)} /> h
						</span>
					)}
				</span>
				{weekly ? <WeekCells row={row} /> : <TotalsCells row={row} />}
				<span className="text-right font-semibold tabular-nums">
					<Num value={row.score} />
				</span>
			</Link>
		</li>
	);
}

/**
 * The board below the podium: place, the guild with its pennant, its
 * members and hours, and its score. A weekly board adds the places moved
 * since yesterday and the level. The viewer's own guild is pinned under the
 * list when it is off the page (plain, not sticky: it must not cover rows
 * above the phone's tab bar).
 */
export function BoardRows({
	hrefFor,
	mine,
	pinMine = true,
	rows,
	scoreLabel,
	showOpen,
	weekly = false,
}: {
	hrefFor: (tag: string) => string;
	/** The viewer's guild: lit in the list. */
	mine: BoardRow | null;
	/** Pin the viewer's guild under the list when it is not in `rows`. */
	pinMine?: boolean;
	/** Rows after the podium, or a whole page of them. */
	rows: BoardRow[];
	scoreLabel: string;
	/** Mark guilds anyone can join (for a player without one). */
	showOpen: boolean;
	/** The rows carry last week's place, counted members and level. */
	weekly?: boolean;
}) {
	const pinned =
		pinMine && mine?.position && !rows.some((r) => r.guild.id === mine.guild.id)
			? mine
			: null;
	if (rows.length === 0 && !pinned) {
		return null;
	}
	return (
		<div>
			<div
				aria-hidden="true"
				className={cn(
					weekly ? WEEK_GRID : TOTALS_GRID,
					"pb-1.5 text-[11px] text-muted-foreground uppercase tracking-wide"
				)}
			>
				<span className="text-right">#</span>
				{weekly ? <span /> : null}
				<span>Guild</span>
				{weekly ? (
					<>
						<span className="text-right max-sm:hidden">Counted</span>
						<span className="text-right max-sm:hidden">Level</span>
					</>
				) : (
					<>
						<span className="text-right max-lg:hidden">Since</span>
						<span className="text-right max-sm:hidden">Members</span>
						<span className="text-right max-sm:hidden">Hours</span>
					</>
				)}
				<span className="text-right">{scoreLabel}</span>
			</div>
			<ol className="space-y-0.5" start={rows[0]?.position ?? undefined}>
				{rows.map((row) => (
					<Row
						href={hrefFor(row.guild.tag)}
						key={row.guild.id}
						mine={row.guild.id === mine?.guild.id}
						row={row}
						showOpen={showOpen}
						weekly={weekly}
					/>
				))}
			</ol>
			{pinned ? (
				<ol
					aria-label="Your guild"
					className="mt-3"
					start={pinned.position ?? undefined}
				>
					<Row
						href={hrefFor(pinned.guild.tag)}
						mine
						row={pinned}
						showOpen={false}
						weekly={weekly}
					/>
				</ol>
			) : null}
		</div>
	);
}
