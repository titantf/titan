"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";

import { LevelNum, Num } from "@/components/core/num";

import { GuildName, Moved } from "../parts";
import type { BoardRow } from "../types";

const GRID =
	"grid grid-cols-[2rem_1.75rem_minmax(0,1fr)_auto] items-center gap-x-2 px-2 sm:grid-cols-[2.5rem_2.25rem_minmax(0,1fr)_5.5rem_4rem_5.5rem] sm:gap-x-3 sm:px-3";
const PAGE = 10;

function Row({
	href,
	mine,
	row,
	showCounted,
	showOpen,
}: {
	href: string;
	mine: boolean;
	row: BoardRow;
	showCounted: boolean;
	showOpen: boolean;
}) {
	return (
		<li>
			<Link
				className={cn(
					GRID,
					"rounded-lg py-2 text-sm hover:bg-tint",
					mine && "bg-tint-strong hover:bg-tint-strong"
				)}
				href={href as Route}
				prefetch={false}
			>
				<span className="text-right font-semibold text-muted-foreground tabular-nums">
					{row.position}
				</span>
				<Moved position={row.position} yesterday={row.positionYesterday} />
				<span className="flex min-w-0 items-center gap-2">
					<GuildName flag={row.guild} />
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
				<span className="text-right text-muted-foreground text-xs tabular-nums max-sm:hidden">
					{showCounted
						? `${row.counted} of ${row.memberCount}`
						: row.memberCount}
				</span>
				<span className="text-right text-muted-foreground text-xs tabular-nums max-sm:hidden">
					Lv <LevelNum value={row.level} />
				</span>
				<span className="text-right font-semibold tabular-nums">
					<Num value={row.score} />
				</span>
			</Link>
		</li>
	);
}

/**
 * The board below the podium: place, places moved since yesterday, the
 * guild with its pennant, how many of its members count, level and score.
 * The viewer's own guild is pinned under the list when it is off the page
 * (plain, not sticky: it must not cover rows above the phone's tab bar).
 */
export function BoardRows({
	hrefFor,
	mine,
	rows,
	scoreLabel,
	showCounted = true,
	showOpen,
	startAt = 4,
}: {
	hrefFor: (tag: string) => string;
	mine: BoardRow | null;
	/** Rows after the podium (or from the top, with `startAt` 1). */
	rows: BoardRow[];
	scoreLabel: string;
	/** "15 of 42" (whose points count); false shows the member count alone. */
	showCounted?: boolean;
	/** Mark guilds anyone can join (for a player without one). */
	showOpen: boolean;
	/** The place of the first row: 4 under a podium. */
	startAt?: number;
}) {
	const [all, setAll] = useState(false);
	const short = PAGE - (startAt - 1);
	const shown = all ? rows : rows.slice(0, short);
	const pinned =
		mine &&
		mine.position >= startAt &&
		!shown.some((r) => r.guild.id === mine.guild.id)
			? mine
			: null;
	return (
		<div>
			<div
				aria-hidden="true"
				className={cn(
					GRID,
					"pb-1.5 text-[11px] text-muted-foreground uppercase tracking-wide"
				)}
			>
				<span className="text-right">#</span>
				<span />
				<span>Guild</span>
				<span className="text-right max-sm:hidden">
					{showCounted ? "Counted" : "Members"}
				</span>
				<span className="text-right max-sm:hidden">Level</span>
				<span className="text-right">{scoreLabel}</span>
			</div>
			<ol className="space-y-0.5" start={startAt}>
				{shown.map((row) => (
					<Row
						href={hrefFor(row.guild.tag)}
						key={row.guild.id}
						mine={row.guild.id === mine?.guild.id}
						row={row}
						showCounted={showCounted}
						showOpen={showOpen}
					/>
				))}
			</ol>
			{rows.length > short ? (
				<Button
					className="mt-2 w-full text-muted-foreground"
					onClick={() => setAll(!all)}
					size="sm"
					variant="ghost"
				>
					{all
						? `Show the top ${PAGE}`
						: `Show all ${rows.length + startAt - 1} guilds`}
				</Button>
			) : null}
			{pinned ? (
				<ol
					aria-label="Your guild"
					className="mt-3 rounded-xl border border-dashed p-1"
				>
					<Row
						href={hrefFor(pinned.guild.tag)}
						mine
						row={pinned}
						showCounted={showCounted}
						showOpen={false}
					/>
				</ol>
			) : null}
		</div>
	);
}
