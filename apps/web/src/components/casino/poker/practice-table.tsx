"use client";

import type { Rng } from "@hype/contracts/daily-games/rng";
import { POKER_LIMITS } from "@hype/contracts/poker-rules";
import { Button } from "@hype/ui/components/button";
import type { Route } from "next";
import Link from "next/link";
import { useEffect, useState } from "react";

import { SfxToggle } from "@/components/core/micro/sfx-toggle";
import { useMe } from "@/hooks/use-me";
import { formatNumber } from "@/lib/format";
import { playSfx } from "@/lib/sfx";
import { TableBar } from "../tables/slip-bar";
import { TurnPart } from "../tables/turn-part";
import { HandLine } from "./action-bar";
import { PracticeCoins } from "./coins";
import {
	dealPractice,
	knownTo,
	newPractice,
	PRACTICE_CHAIR,
	PRACTICE_STACK,
	PRACTICE_TABLE,
	playPractice,
	practiceView,
} from "./practice";
import { playBot } from "./practice-bots";
import { practiceStatus, practiceWait } from "./practice-words";
import { isLive, ownOptions, seatAt, shownTable } from "./table-state";
import { TableSurface } from "./table-surface";
import { TurnButtons } from "./turn-buttons";
import { useTableNews } from "./use-poker";
import { practiceCoinWords } from "./words";

/** How long a bot thinks; shorter once the player has folded. */
const THINKS_MS = 900;
const HURRIES_MS = 350;
const RANGE = 2 ** 32;

const random: Rng = () =>
	(crypto.getRandomValues(new Uint32Array(1))[0] ?? 0) / RANGE;

function PracticeHead() {
	const { big, small } = POKER_LIMITS[PRACTICE_TABLE];
	return (
		<div className="flex items-start justify-between gap-2">
			<p className="min-w-0 text-muted-foreground text-xs">
				You and five bots, with {formatNumber(PRACTICE_STACK)} free coins each.
				They are worth nothing and stay on this page. Blinds {small} and {big}.{" "}
				<Link
					className="underline underline-offset-2"
					href={"/docs/casino/poker" as Route}
				>
					How to play
				</Link>
			</p>
			<SfxToggle />
		</div>
	);
}

/** Poker alone against bots (#848): no account, no wallet, no clock. */
export function PracticeTable() {
	const me = useMe().data?.profile;
	const [game, setGame] = useState(newPractice);
	const view = practiceView(game, {
		avatar: me?.avatar ?? "",
		id: "you",
		name: me?.name || "You",
		nameColor: me?.nameColor ?? "",
		steamId: me?.steamId ?? "",
	});
	const { round } = view;
	const { cards } = knownTo(game, PRACTICE_CHAIR);
	const seat = seatAt(round.seats, PRACTICE_CHAIR);
	const live = seat !== null && isLive(seat);
	useTableNews(view, cards, practiceCoinWords);

	useEffect(() => {
		const turn = game.hand?.turn ?? null;
		if (turn === null || turn === PRACTICE_CHAIR) {
			return;
		}
		const timer = setTimeout(
			() => setGame(playBot(game, random)),
			live ? THINKS_MS : HURRIES_MS
		);
		return () => clearTimeout(timer);
	}, [game, live]);

	const options = ownOptions(view);
	return (
		<PracticeCoins>
			<div className="space-y-4">
				<TableSurface
					cards={cards}
					clockOffset={0}
					head={<PracticeHead />}
					onPick={null}
					picked={null}
					shown={shownTable(view)}
					status={practiceStatus(view)}
					view={view}
				/>
				<TableBar atEnd>
					{round.playing && live ? (
						<HandLine board={round.board} cards={cards} />
					) : null}
					{options && seat ? (
						<TurnButtons
							clockOffset={0}
							key={`${round.number}-${round.step}`}
							onMove={(move, to) => setGame(playPractice(game, move, to))}
							options={options}
							seat={seat}
							view={view}
						/>
					) : (
						<TurnPart label="Your table">
							<p className="px-1.5 text-muted-foreground text-sm" role="status">
								{practiceWait(view)}
							</p>
							{round.playing ? null : (
								<Button
									className="h-12 w-full"
									onClick={() => {
										playSfx("tick");
										setGame(dealPractice(game, random));
									}}
									size="lg"
								>
									{view.last ? "Next hand" : "Deal the cards"}
								</Button>
							)}
						</TurnPart>
					)}
				</TableBar>
			</div>
		</PracticeCoins>
	);
}
