"use client";

import {
	SLIDE_DEFAULT_TARGET,
	SLIDE_MAX_TARGET,
	SLIDE_MIN_TARGET,
	SLIDE_TARGETS,
} from "@hype/contracts/slide-rules";
import type {
	PlaceSlideBetInput,
	SlideRound,
	SlideView,
} from "@hype/contracts/solo";
import { type SoloTable, soloText } from "@hype/contracts/solo-rules";
import { Skeleton } from "@hype/ui/components/skeleton";
import dynamic from "next/dynamic";
import { useState } from "react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { useMe } from "@/hooks/use-me";
import { shownBalance } from "@/lib/held-coins";
import { optionalPart } from "@/lib/optional-part";
import { toast } from "@/lib/toast";
import { parseMultiplier } from "../crash/crash-state";
import { BetField, ChoiceRow, Fact, SoloBetForm, useStake } from "./bet-form";
import { SoloFrame, SoloLayout } from "./solo-frame";
import { SoloRoundPanel } from "./solo-round-panel";
import { coinsOf, percentText, resultText, slideOdds } from "./solo-state";
import { hasRound, useHeldRounds, useSoloAction } from "./use-solo";

/** Loads after the page: without it the results still come in. */
const SlideReel = dynamic(
	() => optionalPart(import("./slide-reel").then((m) => m.SlideReel)),
	{ loading: () => <Skeleton className="h-44 rounded-xl" />, ssr: false }
);

/** 150 as "1.5", as a player types it. */
const typedTarget = (target: number): string => String(target / 100);

const TARGETS = SLIDE_TARGETS.map((target) => ({
	name: `Target ${soloText(target)}`,
	text: `${typedTarget(target)}x`,
	value: String(target),
}));

/** The chance of the target and what it wins with the coins typed now. */
function Odds({ coins, target }: { coins: number; target: number }) {
	const { chance, profit } = slideOdds(coins, target);
	return (
		<>
			<Fact label="Chance">{percentText(chance)}</Fact>
			<Fact label="Win">
				<CurrencyAmount amount={profit} currency="luckycoins" sign="+" />
			</Fact>
		</>
	);
}

function SlideTable({ table, view }: { table: SoloTable; view: SlideView }) {
	const { next } = view;
	const me = useMe();
	const stake = useStake("slide", table);
	const [targetText, setTargetText] = useState(
		typedTarget(SLIDE_DEFAULT_TARGET)
	);
	// The same field and the same range as the automatic cash-out of crash.
	const target = parseMultiplier(targetText);
	const { held, hold, land } = useHeldRounds<SlideRound>();
	const place = useSoloAction<PlaceSlideBetInput, SlideRound>({
		game: "slide",
		onDone: (after, bet) => {
			const played = after.last.find((one) => one.number === bet.round);
			if (played) {
				hold(played);
			}
		},
		path: "bets",
		wasDone: (after, bet) => hasRound(after, bet.round),
	});

	const newest = held.at(-1);
	const sliding = newest && !newest.landed ? newest.round : null;
	const secretFrom = place.isPending ? place.variables.round : sliding?.number;
	/** Without the round whose result the reel still has to show. */
	const last = view.last.filter(
		({ number }) => secretFrom === undefined || number < secretFrom
	);
	const [before] = last;
	let result = "Pick a target. The reel has to reach it.";
	if (sliding) {
		result = `The reel is running. Your target is ${soloText(sliding.target)}.`;
	} else if (before) {
		result = `Last round: ${resultText(before)}`;
	}
	// Its answer is in the list of held rounds a moment before it stops pending.
	const waiting =
		place.isPending && newest?.round.number !== place.variables.round
			? place.variables.coins
			: 0;
	const balance = me.data
		? shownBalance({
				balance: me.data.balances.luckycoins,
				held,
				readAt: me.dataUpdatedAt,
				waiting,
			})
		: null;
	return (
		<SoloLayout
			bar={
				<SoloBetForm
					balance={balance}
					busy={place.isPending}
					button="Slide"
					choice={
						<ChoiceRow
							choices={TARGETS}
							label="Target"
							onChoose={(value) => setTargetText(typedTarget(Number(value)))}
							value={String(target)}
						/>
					}
					facts={
						target === null ? null : (
							<Odds coins={coinsOf(stake.text)} target={target} />
						)
					}
					field={
						<BetField
							id="solo-target"
							invalid={target === null}
							label="Target"
							mode="decimal"
							onText={setTargetText}
							text={targetText}
						/>
					}
					game="slide"
					locked={sliding !== null || !next}
					onCoins={(coins) => {
						if (target === null) {
							toast.error(
								`Pick a target from ${soloText(SLIDE_MIN_TARGET)} to ${soloText(SLIDE_MAX_TARGET)}.`,
								{ id: "solo-target" }
							);
						} else if (next) {
							place.mutate({ coins, round: next.number, table, target });
						}
					}}
					stake={stake}
					table={table}
				/>
			}
			board={
				<SlideReel
					onStop={land}
					round={
						newest
							? { id: newest.round.number, result: newest.round.result }
							: null
					}
					target={
						sliding?.target ??
						target ??
						newest?.round.target ??
						SLIDE_DEFAULT_TARGET
					}
				/>
			}
			ended={sliding ? null : newest?.round}
			game="slide"
			last={last}
			panel={
				<SoloRoundPanel
					checkable={before?.number ?? null}
					game="slide"
					open={false}
					round={next}
				/>
			}
			result={result}
			signedIn={Boolean(me.data)}
			table={table}
		/>
	);
}

/** Slide (#6313): pick a target, and win when the reel gets that far. */
export const SlideGame = ({ initial }: { initial: SlideView | null }) => (
	<SoloFrame<SlideRound> game="slide" initial={initial}>
		{(view, table) => <SlideTable table={table} view={view} />}
	</SoloFrame>
);
