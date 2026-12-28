"use client";

// One mission of the MvM Book (#4074): faded until it is finished, then its
// stars, the best time, what the next star asks for and the four star chests.
import {
	BOOK_MOST_STARS,
	BOOK_STARS,
	type BookChestState,
	type BookMine,
	type BookMission,
	type BookStar,
	bookChestState,
} from "@hype/contracts/mission-book";
import { missionDifficulty } from "@hype/contracts/mission-difficulty";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, ClockIcon, LogInIcon, StarIcon } from "lucide-react";
import Link from "next/link";

import { JoinLink } from "@/components/servers/join-link";
import type { ServerView } from "@/components/servers/types";
import { serverName } from "@/components/servers/utils";
import { useInGame } from "@/hooks/use-in-game";
import { countLabel } from "@/lib/format";
import { qualityTextColor } from "@/lib/name-color";

import { ChestPicture } from "../mission-star-rewards";
import { missionTimesHref } from "../mission-times";
import {
	bestLine,
	chestNotes,
	chestOf,
	EXTRA_TEXT,
	nextLine,
} from "./book-text";

const STEPS = Array.from({ length: BOOK_MOST_STARS }, (_, i) => i + 1);

/** "3 of 5" as stars. */
function StarRow({ stars }: { stars: number }) {
	return (
		<p className="flex items-center gap-0.5">
			{STEPS.map((step) => (
				<StarIcon
					aria-hidden
					className={cn(
						"size-4",
						step <= stars
							? "fill-current text-brand-text"
							: "text-muted-foreground/50"
					)}
					key={step}
				/>
			))}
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

/** The state of a mission: its stars once finished, else in words. */
function Standing({ mine }: { mine: BookMine | undefined }) {
	if (mine?.finished) {
		return <StarRow stars={mine.stars} />;
	}
	return (
		<p className="font-semibold text-xs">
			{mine ? "Played, not finished yet" : "Not played yet"}
		</p>
	);
}

/** The times: your best, and what the next star asks for. */
function Times({ mine }: { mine: BookMine }) {
	const best = bestLine(mine);
	const next = nextLine(mine);
	return (
		<div className="space-y-0.5 text-xs">
			{best ? (
				<p>
					<span className="text-muted-foreground">Best </span>
					<b className="tabular-nums">{best}</b>
				</p>
			) : null}
			{next ? <p className="text-muted-foreground">{next}</p> : null}
		</div>
	);
}

export function MissionCard({
	map,
	mission,
	server,
}: {
	map: string;
	mission: BookMission;
	/** One that plays it now and has room. */
	server: ServerView | undefined;
}) {
	const { extra, id, mine, name, tier, waves } = mission;
	const finished = mine?.finished === true;
	const facts = [
		missionDifficulty({ id, map, tier }),
		waves === null ? null : countLabel(waves, "wave"),
	].filter(Boolean);
	const notes = mine && !extra ? chestNotes(mine) : [];
	// A mission that pays nothing now can have paid before.
	const chests = !extra || (mine?.paid.length ?? 0) > 0;
	return (
		<article
			className={cn(
				"relative flex w-full flex-col gap-2.5 rounded-lg p-3 transition-colors hover:bg-tint-strong has-[h3_a:focus-visible]:ring-2 has-[h3_a:focus-visible]:ring-ring",
				finished ? "bg-card" : "bg-card/40 text-muted-foreground"
			)}
			data-state={finished ? "finished" : "missing"}
		>
			<div className="space-y-1">
				<h3 className="break-words font-bold text-sm leading-tight">
					<Link
						className="outline-none after:absolute after:inset-0 focus-visible:underline"
						href={missionTimesHref(id)}
						prefetch={false}
					>
						{name}
					</Link>
				</h3>
				{facts.length > 0 ? (
					<p className="text-muted-foreground text-xs">{facts.join(", ")}</p>
				) : null}
				<Standing mine={mine} />
			</div>
			{finished ? <Times mine={mine} /> : null}
			{extra ? <p className="text-xs">{EXTRA_TEXT[extra]}</p> : null}
			{notes.map((note) => (
				<p className="text-xs" key={note}>
					{note}
				</p>
			))}
			{server ? <PlayedNow server={server} /> : null}
			{chests ? (
				<ul
					aria-label={`Star chests of ${name}`}
					className="mt-auto grid grid-cols-4 gap-1 pt-1"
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
		</article>
	);
}
