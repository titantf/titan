"use client";

import {
	TITLES_BOARD_CARD_ROWS,
	type TitlesBoard,
	type TitlesBoardRow,
} from "@hype/contracts/titles-board";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { ArrowRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useId } from "react";

import { Num } from "@/components/core/num";
import { PlayerName } from "@/components/flair/player-name";
import { PlayerLevel } from "@/components/player/player-level";
import { AuthorAvatar } from "@/components/social/author";
import { PlayerLink } from "@/components/social/profile-hover";
import { api } from "@/lib/api-client";

import { TITLES_PATH } from "./query";
import { TitleChip } from "./title-chip";

/** The full list: the Most titles tab of the leaderboards. */
export const TITLES_BOARD_HREF = "/leaderboards/titles" as Route;

/** Rows a phone shows: the card stays short in the page flow. */
const COMPACT_ROWS = 3;
/** The board is shared for five minutes on the server. */
const STALE_MS = 5 * 60_000;

const titlesWord = (count: number) => (count === 1 ? "title" : "titles");

function BoardRow({ compact, row }: { compact: boolean; row: TitlesBoardRow }) {
	const { player } = row;
	return (
		<li className="flex items-center gap-2.5">
			<span className="w-4 shrink-0 text-right font-bold text-muted-foreground text-xs tabular-nums">
				{row.place}
			</span>
			<PlayerLink
				aria-label={player.name}
				className="shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
				steamId={player.steamId}
			>
				<AuthorAvatar author={{ ...player, plus: false }} size="sm" />
			</PlayerLink>
			<span className="flex min-w-0 flex-1 flex-col gap-0.5">
				<PlayerLink
					className="min-w-0 truncate font-semibold text-sm leading-tight hover:underline"
					steamId={player.steamId}
				>
					<PlayerName
						className="truncate"
						flair={player.flair}
						nameColor={player.nameColor}
						steamId={player.steamId}
						tags={player.tags}
					>
						{player.name}
					</PlayerName>
				</PlayerLink>
				<span className="flex items-center gap-1.5">
					<PlayerLevel
						level={player.level}
						marks={false}
						rebirths={player.rebirths}
						steamId={player.steamId}
					/>
				</span>
			</span>
			<span className="flex shrink-0 flex-col items-end gap-1">
				<span className="font-bold text-sm tabular-nums leading-none">
					<Num value={row.count} />
					<span className="sr-only"> {titlesWord(row.count)}</span>
				</span>
				{compact ? null : <TitleChip title={{ id: row.best.id }} />}
			</span>
		</li>
	);
}

function MyPlace({ me }: { me: NonNullable<TitlesBoard["me"]> }) {
	if (me.place === null) {
		return (
			<p className="mt-3 text-muted-foreground text-xs">
				No titles for you yet.{" "}
				<Link
					className="font-semibold text-brand-text hover:underline"
					href={"/titles" as Route}
				>
					See the races
				</Link>
			</p>
		);
	}
	return (
		<p className="mt-3 text-muted-foreground text-xs">
			You are{" "}
			<span className="font-bold text-foreground">
				#<Num value={me.place} />
			</span>{" "}
			with <Num value={me.count} /> {titlesWord(me.count)}
		</p>
	);
}

/**
 * Home page card: the players with the most titles, each with their face,
 * name, level and their rarest title, and the viewer's own place when signed
 * in. `compact` is the short form in the phone's page flow (three rows, no
 * title chips). Nothing renders until someone has earned a title.
 */
export function TitlesBoardCard({
	className,
	compact = false,
}: {
	className?: string;
	compact?: boolean;
}) {
	const headingId = useId();
	const query = useQuery({
		queryFn: () =>
			api.get<TitlesBoard>(
				`${TITLES_PATH}/board?limit=${TITLES_BOARD_CARD_ROWS}`
			),
		queryKey: ["titles", "board", TITLES_BOARD_CARD_ROWS],
		retry: false,
		staleTime: STALE_MS,
	});
	const board = query.data;
	if (!board || board.rows.length === 0) {
		return null;
	}
	const rows = compact ? board.rows.slice(0, COMPACT_ROWS) : board.rows;
	return (
		<section
			aria-labelledby={headingId}
			className={cn(
				"rounded-2xl bg-muted/60",
				compact ? "p-3" : "p-4",
				className
			)}
		>
			<div
				className={cn(
					"flex items-baseline justify-between gap-3",
					compact ? "mb-2" : "mb-3"
				)}
			>
				<h2
					className={cn(
						"font-display font-extrabold uppercase leading-none",
						compact ? "text-[17px]" : "text-[22px]"
					)}
					id={headingId}
				>
					Most titles
				</h2>
				<Link
					className="flex shrink-0 items-center gap-1 font-semibold text-brand-text text-xs hover:underline"
					href={TITLES_BOARD_HREF}
				>
					See all <ArrowRightIcon aria-hidden="true" className="size-3" />
				</Link>
			</div>
			<ol className={compact ? "space-y-2" : "space-y-3"}>
				{rows.map((row) => (
					<BoardRow compact={compact} key={row.player.steamId} row={row} />
				))}
			</ol>
			{board.me ? <MyPlace me={board.me} /> : null}
		</section>
	);
}
