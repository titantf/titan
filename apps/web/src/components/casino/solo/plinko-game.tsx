"use client";

import {
	PLINKO_PAYS,
	PLINKO_RISK_NAMES,
	PLINKO_RISKS,
	type PlinkoRisk,
} from "@hype/contracts/plinko-rules";
import type { PlinkoRound, PlinkoView } from "@hype/contracts/solo";
import type { SoloTable } from "@hype/contracts/solo-rules";
import { Skeleton } from "@hype/ui/components/skeleton";
import dynamic from "next/dynamic";
import { useState } from "react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { useMe } from "@/hooks/use-me";
import { shownBalance } from "@/lib/held-coins";
import { optionalPart } from "@/lib/optional-part";
import { ChoiceRow, Fact, SoloBetForm, useStake } from "./bet-form";
import { SoloFrame, SoloLayout } from "./solo-frame";
import { SoloRoundPanel } from "./solo-round-panel";
import { coinsOf, plinkoBest, resultText } from "./solo-state";
import { useDrops } from "./use-drops";

/** Loads after the page: without it the results still come in. */
const PlinkoBoard = dynamic(
	() => optionalPart(import("./plinko-board").then((m) => m.PlinkoBoard)),
	{
		loading: () => (
			<Skeleton className="mx-auto aspect-square w-full max-w-xl rounded-xl" />
		),
		ssr: false,
	}
);

function PlinkoTable({ table, view }: { table: SoloTable; view: PlinkoView }) {
	const me = useMe();
	const stake = useStake("plinko", table);
	const [risk, setRisk] = useState<PlinkoRisk>("medium");
	const { balls, drop, full, held, isSecret, land, waiting } = useDrops(view);

	const last = view.last.filter((round) => !isSecret(round));
	const landed = held.findLast((one) => one.landed)?.round;
	const busy = balls.length + waiting.length > 0;
	const [before] = last;
	let result = "Drop a ball. The slots at the edges pay most.";
	if (busy) {
		result = "The ball is falling.";
	} else if (before) {
		result = `Last round: ${resultText(before)}`;
	}
	const balance = me.data
		? shownBalance({
				balance: me.data.balances.luckycoins,
				held,
				readAt: me.dataUpdatedAt,
				waiting: waiting.reduce((sum, { coins }) => sum + coins, 0),
			})
		: null;
	return (
		<SoloLayout
			bar={
				<SoloBetForm
					balance={balance}
					busy={false}
					button="Drop ball"
					choice={
						<ChoiceRow
							choices={PLINKO_RISKS.map((one) => ({
								name: `${PLINKO_RISK_NAMES[one]} risk`,
								text: PLINKO_RISK_NAMES[one],
								value: one,
							}))}
							// The slots show what the falling balls can pay.
							disabled={busy}
							label="Risk"
							onChoose={(next) => setRisk(next as PlinkoRisk)}
							value={risk}
						/>
					}
					facts={
						<Fact label="Best slot">
							<CurrencyAmount
								amount={plinkoBest(coinsOf(stake.text), risk)}
								currency="luckycoins"
							/>
						</Fact>
					}
					game="plinko"
					locked={full}
					onCoins={(coins) => drop({ coins, risk, table })}
					stake={stake}
					table={table}
				/>
			}
			board={
				<PlinkoBoard balls={balls} onLand={land} pays={PLINKO_PAYS[risk]} />
			}
			ended={landed}
			game="plinko"
			last={last}
			panel={
				<SoloRoundPanel
					checkable={before?.number ?? null}
					game="plinko"
					open={false}
					round={view.next}
				/>
			}
			result={result}
			signedIn={Boolean(me.data)}
			table={table}
		/>
	);
}

/** Plinko (#6313): a ball falls into a slot, and the slot pays. */
export const PlinkoGame = ({ initial }: { initial: PlinkoView | null }) => (
	<SoloFrame<PlinkoRound> game="plinko" initial={initial}>
		{(view, table) => <PlinkoTable table={table} view={view} />}
	</SoloFrame>
);
