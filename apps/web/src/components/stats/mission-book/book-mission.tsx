"use client";

// One mission of the list (#4160): its record, and what a player has on it
// (#4074): faded until it is finished, then the stars, the best time, what the
// next star asks for and the four star chests.
import {
	BOOK_MOST_STARS,
	BOOK_STARS,
	type BookChestState,
	type BookStar,
	bookChestState,
} from "@hype/contracts/mission-book";
import { missionDifficulty } from "@hype/contracts/mission-difficulty";
import type {
	MissionListItem,
	MissionListMine,
} from "@hype/contracts/mission-list";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, ClockIcon, LogInIcon, StarIcon } from "lucide-react";
import Link from "next/link";

import { ViewerDate } from "@/components/core/viewer-date";
import { JoinLink } from "@/components/servers/join-link";
import type { ServerView } from "@/components/servers/types";
import { serverName } from "@/components/servers/utils";
import { CountStepper } from "@/components/steps/stepper";
import { useInGame } from "@/hooks/use-in-game";
import { countLabel } from "@/lib/format";
import { qualityTextColor } from "@/lib/name-color";

import { ChestPicture } from "../mission-star-rewards";
import { Stars } from "../mission-team";
import { missionTimesHref } from "../mission-times";
import {
	bestLine,
	chestNotes,
	chestOf,
	EXTRA_TEXT,
	nextLine,
} from "./book-text";

/** The stars out of 5, one segment each: the chests below open with them. */
function StarSteps({ stars }: { stars: number }) {
	return (
		<p className="flex items-center gap-3">
			<CountStepper className="flex-1" max={BOOK_MOST_STARS} value={stars} />
			<span
				aria-hidden
				className="flex shrink-0 items-center gap-1 font-semibold text-xs tabular-nums"
			>
				{stars}
				<span className="font-normal text-muted-foreground">
					of {BOOK_MOST_STARS}
				</span>
				<StarIcon className="size-3.5 fill-current text-brand-text" />
			</span>
			<span className="sr-only">
				{stars} of {countLabel(BOOK_MOST_STARS, "star")}
			</span>
		</p>
	);
}

const CHEST_WORDS: Readonly<Record<BookChestState, string>> = {
	earned: "earned",
	missing: "missing",
	owed: "on the way",
	waves: "missing",
};

function StarChest({ star, state }: { star: BookStar; state: BookChestState }) {
	const chest = chestOf(star);
	const earned = state === "earned";
	return (
		<li className="flex min-w-0 flex-col items-center gap-0.5 text-center text-xs">
			<span className="relative">
				<span className={cn("block", earned || "opacity-35 grayscale")}>
					<ChestPicture chest={chest} small />
				</span>
				{earned ? (
					<CheckIcon
						aria-hidden
						className="absolute -right-1 -bottom-0.5 size-4 rounded-full bg-card p-0.5 text-success"
						strokeWidth={4}
					/>
				) : null}
				{state === "owed" ? (
					<ClockIcon
						aria-hidden
						className="absolute -right-1 -bottom-0.5 size-4 rounded-full bg-card p-0.5"
					/>
				) : null}
			</span>
			<span
				className={cn("max-w-full truncate", earned && "font-semibold")}
				style={earned ? { color: qualityTextColor(chest) } : undefined}
			>
				{chest}
			</span>
			<span className="inline-flex items-center gap-0.5 text-muted-foreground tabular-nums">
				{star}
				<StarIcon aria-hidden className="size-3 fill-current" />
				<span className="sr-only">stars, {CHEST_WORDS[state]}</span>
			</span>
		</li>
	);
}

/** Where it is played now. The game's own browser cannot open a connect link. */
function PlayedNow({ server }: { server: ServerView }) {
	const inGame = useInGame();
	const name = serverName(server);
	return (
		<div className="relative z-10 flex items-center justify-between gap-2 text-foreground text-xs">
			<p className="flex min-w-0 items-center gap-1.5">
				<span aria-hidden className="size-2 shrink-0 rounded-full bg-success" />
				<span className={cn(inGame || "truncate")}>
					{inGame
						? `Type !servers in chat to go to ${name}.`
						: `Played now on ${name}`}
				</span>
			</p>
			{inGame ? null : (
				<Button
					nativeButton={false}
					render={
						<JoinLink aria-label={`Join ${name}`} href={server.connectUrl} />
					}
					size="sm"
					variant="secondary"
				>
					<LogInIcon aria-hidden="true" />
					Join
				</Button>
			)}
		</div>
	);
}

/** The state of a mission: in words until it is finished, and its stars. */
function Standing({
	mine,
	paysChests,
}: {
	mine: MissionListMine | undefined;
	paysChests: boolean;
}) {
	return (
		<>
			{mine?.finished ? null : (
				<p className="font-semibold text-xs">
					{mine ? "Played, not finished yet" : "Not played yet"}
				</p>
			)}
			{mine?.finished || paysChests ? (
				<StarSteps stars={mine?.stars ?? 0} />
			) : null}
		</>
	);
}

/** The times: your best, and what the next star asks for. */
function Times({ mine }: { mine: MissionListMine }) {
	const best = bestLine(mine);
	const next = nextLine(mine);
	return (
		<div className="space-y-0.5 text-xs">
			{best ? (
				<p>
					<span className="text-muted-foreground">Best </span>
					<b className="tabular-nums">{best}</b>
					{mine.rank === undefined ? null : (
						<span className="text-muted-foreground tabular-nums">
							, rank {mine.rank}
						</span>
					)}
				</p>
			) : null}
			{next ? <p className="text-muted-foreground">{next}</p> : null}
		</div>
	);
}

/** The best of everybody. */
function MissionRecord({
	mission: { record, runs },
}: {
	mission: Pick<MissionListItem, "record" | "runs">;
}) {
	if (!record) {
		return <p className="text-muted-foreground text-xs">No times yet</p>;
	}
	return (
		<div className="space-y-0.5 text-xs">
			<p className="flex flex-wrap items-center gap-x-1.5 text-foreground">
				<span className="text-muted-foreground">Record</span>
				<b className="text-sm tabular-nums">{bestLine({ best: record })}</b>
				{record.stars === undefined ? null : (
					<b>
						<Stars stars={record.stars} />
					</b>
				)}
			</p>
			<p className="text-muted-foreground tabular-nums">
				{countLabel(runs, "run")}, record from{" "}
				<ViewerDate at={record.at} format="date" />
			</p>
		</div>
	);
}

/** What the player has on it, and what is left. */
function MissionProgress({
	mission: { extra, mine, name },
}: {
	mission: Pick<MissionListItem, "extra" | "mine" | "name">;
}) {
	const notes = mine && !extra ? chestNotes(mine) : [];
	// A mission that pays nothing now can have paid before.
	const chests = !extra || (mine?.paid.length ?? 0) > 0;
	return (
		<>
			<Standing mine={mine} paysChests={chests} />
			{mine?.finished ? <Times mine={mine} /> : null}
			{extra ? <p className="text-xs">{EXTRA_TEXT[extra]}</p> : null}
			{notes.map((note) => (
				<p className="text-xs" key={note}>
					{note}
				</p>
			))}
			{chests ? (
				<ul
					aria-label={`Star chests of ${name}`}
					className="mt-auto flex justify-around gap-1 pt-1"
				>
					{BOOK_STARS.map((star) => (
						<StarChest
							key={star}
							star={star}
							state={bookChestState(mine, star)}
						/>
					))}
				</ul>
			) : null}
		</>
	);
}

export function MissionCard({
	hasPlayer,
	mapName,
	mission,
	server,
}: {
	/** The list is of a player: `mine` is theirs, or they never played it. */
	hasPlayer: boolean;
	/** In a list that is not under its map. */
	mapName?: string;
	mission: MissionListItem;
	/** One that plays it now and has room. */
	server: ServerView | undefined;
}) {
	const { mine, name, waves } = mission;
	const faded = hasPlayer && !mine?.finished;
	const facts = [
		mapName === name ? null : mapName,
		missionDifficulty(mission),
		waves === null ? null : countLabel(waves, "wave"),
	].filter(Boolean);
	return (
		<article
			className={cn(
				"relative flex w-full flex-col gap-2.5 rounded-lg p-3 transition-colors hover:bg-tint-strong has-[h3_a:focus-visible]:ring-2 has-[h3_a:focus-visible]:ring-ring",
				faded ? "bg-card/40 text-muted-foreground" : "bg-card"
			)}
			data-faded={faded || undefined}
		>
			<div className="space-y-1">
				<h3 className="break-words font-bold text-sm leading-tight">
					<Link
						className="outline-none after:absolute after:inset-0 focus-visible:underline"
						href={missionTimesHref(mission.id)}
						prefetch={false}
					>
						{name}
					</Link>
				</h3>
				{facts.length > 0 ? (
					<p className="text-muted-foreground text-xs">{facts.join(", ")}</p>
				) : null}
			</div>
			<MissionRecord mission={mission} />
			{server ? <PlayedNow server={server} /> : null}
			{hasPlayer ? <MissionProgress mission={mission} /> : null}
		</article>
	);
}
