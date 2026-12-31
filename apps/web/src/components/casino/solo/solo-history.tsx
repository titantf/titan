"use client";

import { SOLO_GAME_NAMES, type SoloGame } from "@hype/contracts/solo-rules";
import type { Route } from "next";
import Link from "next/link";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { RelativeTime } from "@/components/site/relative-time";
import { roundName } from "../crash/crash-mark";
import { CursorList, useCursorList } from "../cursor-list";
import { SAMPLE_DATE, sampleHex } from "../samples";
import { HISTORY_ROW, TableHistory } from "../tables/history";
import { SoloMark } from "./solo-mark";
import { choiceText, type SoloRound } from "./solo-state";
import { soloKey } from "./use-solo";

const LIMIT = 25;

/** Layout only (never shown): what the rounds of all games have. */
const sampleRound = (n: number) => ({
	coins: 10,
	createdAt: SAMPLE_DATE,
	hash: sampleHex(64),
	multiplier: 190,
	number: 480 - n,
	payout: 19,
	publicSeed: "8509873841",
	settledAt: SAMPLE_DATE,
	status: "settled" as const,
	table: "scrap" as const,
});

/** Layout only (never shown): rounds while the list loads. */
const SAMPLES: Record<SoloGame, SoloRound[]> = {
	mines: Array.from({ length: 8 }, (_, n) => ({
		...sampleRound(n),
		gems: [0, 1, 2, 3],
		hit: null,
		layout: [4, 5, 6],
		mines: 3,
	})),
	plinko: Array.from({ length: 8 }, (_, n) => ({
		...sampleRound(n),
		path: [1, 1, 1, 0, 0, 0, 1, 1, 1, 1, 1, 1],
		risk: "medium" as const,
		slot: 9,
	})),
	slide: Array.from({ length: 8 }, (_, n) => ({
		...sampleRound(n),
		result: 231,
		target: 190,
	})),
};

function RoundRow({ game, round }: { game: SoloGame; round: SoloRound }) {
	return (
		<li className={HISTORY_ROW}>
			<SoloMark round={round} />
			<span className="font-medium">
				{roundName(round.table, round.number)}
			</span>
			<span className="min-w-0 flex-1 basis-40 text-muted-foreground">
				{choiceText(round)}
			</span>
			<span className="text-muted-foreground">
				Bet <CurrencyAmount amount={round.coins} currency="luckycoins" />
			</span>
			{round.status === "refunded" ? (
				<span>Given back</span>
			) : (
				<span>
					Paid <CurrencyAmount amount={round.payout} currency="luckycoins" />
				</span>
			)}
			{round.settledAt ? (
				<span className="text-muted-foreground text-xs">
					<RelativeTime date={round.settledAt} />
				</span>
			) : null}
			<Link
				aria-label={`Check round ${round.number}`}
				className="underline underline-offset-2"
				href={`/arcade/${game}/fair?number=${round.number}` as Route}
			>
				Check
			</Link>
		</li>
	);
}

/** The rounds of the viewer (`mine`) or of everybody (`history`). */
function Rounds({ game, of }: { game: SoloGame; of: "history" | "mine" }) {
	const list = useCursorList<SoloRound>({
		limit: LIMIT,
		path: `/api/casino/${game}/${of}`,
		queryKey: [...soloKey(game), of],
	});
	const mine = of === "mine";
	return (
		<CursorList
			emptyDescription="A round is listed here once it is over."
			emptyTitle={
				mine
					? `You have not played ${SOLO_GAME_NAMES[game]} yet`
					: "No rounds yet"
			}
			errorTitle="Couldn't load the rounds"
			label="Loading the rounds"
			list={list}
			sample={SAMPLES[game]}
		>
			{(rounds) => (
				<ul className="space-y-2">
					{rounds.map((round) => (
						<RoundRow game={game} key={round.number} round={round} />
					))}
				</ul>
			)}
		</CursorList>
	);
}

/** A round is of one player, so there is one list for all tables. */
const EVERYBODY = ["all"] as const;
type Everybody = (typeof EVERYBODY)[number];
const isEverybody = (value: unknown): value is Everybody => value === "all";

/** The viewer's rounds, or those of everybody (`?show=all`). */
export function SoloHistory({ game }: { game: SoloGame }) {
	return (
		<TableHistory
			first="all"
			isTable={isEverybody}
			names={{ all: "All rounds" }}
			tables={EVERYBODY}
			yours={<Rounds game={game} of="mine" />}
			yoursLabel="Your rounds"
		>
			{() => <Rounds game={game} of="history" />}
		</TableHistory>
	);
}
