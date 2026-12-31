"use client";

import type { HireJobView, HireMine } from "@hype/contracts/hire";
import { Button } from "@hype/ui/components/button";

import {
	GetCurrencyButton,
	MissingNote,
} from "@/components/commerce/swap/get-currency-button";
import { ConfirmButton } from "@/components/core/confirm-button";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { useServerNow } from "@/hooks/use-server-now";
import { countLabel, formatClock } from "@/lib/format";

import { DealSummary } from "./deal-summary";
import { fullSplit, otherOf, sideOf } from "./hire-model";
import { HirePerson } from "./hire-person";
import { useAnswer, useEndJob } from "./use-hire";

function AnswerButtons({
	ask,
	late,
	mine,
	steamId,
}: {
	ask: HireJobView;
	late: boolean;
	mine: HireMine;
	steamId: string;
}) {
	const answer = useAnswer(ask.id);
	const iPay = sideOf(ask, steamId) === "hirer";
	const missing = iPay ? Math.max(0, ask.totalGems - mine.gems) : 0;
	return (
		<div className="flex flex-wrap items-center gap-2">
			{missing > 0 ? (
				<>
					<MissingNote amount={missing} currency="gems" />
					<GetCurrencyButton amount={missing} currency="gems" size="sm" />
				</>
			) : (
				<ConfirmButton
					body={
						<DealSummary
							feePercent={ask.feePercent}
							minutes={ask.minutes}
							pricePerMinute={ask.pricePerMinute}
						/>
					}
					busy={answer.isPending}
					confirmLabel="Accept"
					description={
						iPay
							? "Titan takes the gems from you now and holds them until the job ends."
							: "Titan takes the gems from the hirer now and holds them until the job ends."
					}
					disabled={late || mine.job !== null}
					onConfirm={() => answer.mutate({ accept: true })}
					title={
						iPay
							? `Hire ${ask.target.name}?`
							: `Stand as a target for ${ask.hirer.name}?`
					}
					variant="default"
				>
					Accept
				</ConfirmButton>
			)}
			<Button
				busy={answer.isPending}
				disabled={late}
				onClick={() => answer.mutate({ accept: false })}
				size="sm"
				variant="outline"
			>
				Decline
			</Button>
		</div>
	);
}

function TakeBack({ ask }: { ask: HireJobView }) {
	const end = useEndJob(ask.id, "Taken back. No gems moved.");
	return (
		<Button
			busy={end.isPending}
			onClick={() => end.mutate(undefined)}
			size="sm"
			variant="outline"
		>
			Take it back
		</Button>
	);
}

function Ask({
	ask,
	mine,
	now,
	steamId,
}: {
	ask: HireJobView;
	mine: HireMine;
	now: number;
	steamId: string;
}) {
	const left = Math.max(0, Date.parse(ask.answerBy) - now);
	const asked = ask.askerSteamId === steamId;
	const iPay = sideOf(ask, steamId) === "hirer";
	const wants = iPay ? "Wants to stand as your target" : "Wants to hire you";
	return (
		<li className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/40 p-3">
			<div className="space-y-1.5">
				<HirePerson
					player={otherOf(ask, steamId)}
					sub={asked ? "Has to say yes" : wants}
				/>
				<p className="text-sm">
					{countLabel(ask.minutes, "minute")}, you {iPay ? "pay" : "get"}{" "}
					<CurrencyAmount
						amount={iPay ? ask.totalGems : fullSplit(ask).paidGems}
						currency="gems"
					/>
					.{" "}
					<span
						className="text-muted-foreground tabular-nums"
						suppressHydrationWarning
					>
						{left > 0 ? `${formatClock(left)} left to answer` : "Time is up"}
					</span>
				</p>
			</div>
			{asked ? (
				<TakeBack ask={ask} />
			) : (
				<AnswerButtons
					ask={ask}
					late={left <= 0}
					mine={mine}
					steamId={steamId}
				/>
			)}
		</li>
	);
}

/** Open questions, to me and from me, with the time left to answer. */
export function AsksPanel({
	mine,
	steamId,
}: {
	mine: HireMine;
	steamId: string;
}) {
	const now = useServerNow();
	return (
		<section
			aria-label="Questions"
			className="space-y-3 rounded-2xl bg-card p-4 sm:p-5"
		>
			<h2 className="font-semibold">Waiting for a yes</h2>
			<ul className="grid gap-3">
				{mine.asks.map((ask) => (
					<Ask ask={ask} key={ask.id} mine={mine} now={now} steamId={steamId} />
				))}
			</ul>
		</section>
	);
}
