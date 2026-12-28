"use client";

import {
	cutWords,
	placesWords,
	type RoundState,
	TOURNAMENT_TIE_RULES,
} from "@hype/contracts/tournaments";
import type {
	Tournament,
	TournamentRound,
} from "@hype/contracts/tournaments-schemas";
import { Badge } from "@hype/ui/components/badge";
import { cn } from "@hype/ui/lib/utils";
import { type ReactNode, useId } from "react";

import { RewardList } from "@/components/challenges/reward-tile";
import { EntryAuthor } from "@/components/contests/entry-author";
import { ViewerDate } from "@/components/core/viewer-date";
import { RelativeTime } from "@/components/site/relative-time";
import { countLabel, formatNumber } from "@/lib/format";

import { MyRound } from "./my-round";
import { Standings } from "./standings";

const ROUND_LABEL: Record<RoundState, string> = {
	counting: "Being counted",
	done: "Finished",
	open: "Open now",
	upcoming: "Opens later",
};

export function Part({
	children,
	title,
}: {
	children: ReactNode;
	title: string;
}) {
	const id = useId();
	return (
		<section aria-labelledby={id} className="space-y-3">
			<h3 className="font-semibold text-base" id={id}>
				{title}
			</h3>
			{children}
		</section>
	);
}

function RoundCard({
	current,
	last,
	number,
	round,
}: {
	current: boolean;
	last: boolean;
	number: number;
	round: TournamentRound;
}) {
	const { advanced, endsAt, entered, keep, name, startsAt, state, task } =
		round;
	return (
		<li
			className={cn(
				"space-y-1.5 rounded-xl p-4",
				current ? "bg-tint-strong" : "bg-card"
			)}
		>
			<div className="flex flex-wrap items-center gap-2">
				<h4 className="break-words font-medium text-sm">
					{number}. {name}
				</h4>
				<Badge variant={state === "open" ? "default" : "secondary"}>
					{ROUND_LABEL[state]}
				</Badge>
			</div>
			<p className="text-sm">{task}</p>
			<p className="text-muted-foreground text-xs">
				<ViewerDate at={startsAt} format="time" /> to{" "}
				<ViewerDate at={endsAt} format="time" />
			</p>
			<p className="text-muted-foreground text-xs">
				{entered === null
					? cutWords(keep, last)
					: `${countLabel(entered, "player")} played, ${formatNumber(advanced ?? 0)} ${last ? "won" : "went on"}`}
			</p>
		</li>
	);
}

/** When it starts or ends, under the name. */
function When({ tournament }: { tournament: Tournament }) {
	const { currentRound, endsAt, players, rounds, startsAt, status } =
		tournament;
	const round = currentRound === null ? undefined : rounds[currentRound];
	if (status === "scheduled") {
		return <RelativeTime date={startsAt} prefix="Starts" />;
	}
	if (status === "ended") {
		return (
			<>
				Ended <ViewerDate at={endsAt} />. {countLabel(players, "player")} took
				part.
			</>
		);
	}
	if (!round) {
		return null;
	}
	return (
		<>
			{countLabel(players, "player")} so far.{" "}
			{round.state === "upcoming" ? (
				<RelativeTime date={round.startsAt} prefix={`${round.name} opens`} />
			) : null}
			{round.state === "open" ? (
				<RelativeTime date={round.endsAt} prefix={`${round.name} ends`} />
			) : null}
			{round.state === "counting" ? `${round.name} is being counted.` : null}
		</>
	);
}

/** One tournament with the viewer's round, the schedule and the rewards. */
export function TournamentView({
	children,
	tournament,
}: {
	/** The final places, under the winner. */
	children?: ReactNode;
	tournament: Tournament;
}) {
	const {
		currentRound,
		description,
		leaders,
		name,
		rewards,
		rounds,
		status,
		winner,
	} = tournament;
	// One that ended early never played its later rounds (#4451).
	const shown =
		status === "ended"
			? rounds.filter(({ state }) => state !== "upcoming")
			: rounds;
	const last = shown.length - 1;
	return (
		<div className="space-y-6">
			<div className="space-y-1">
				<h2 className="break-words font-semibold text-xl">{name}</h2>
				<p className="text-muted-foreground text-sm">
					<When tournament={tournament} />
				</p>
				{description ? (
					<p className="max-w-prose whitespace-pre-line break-words text-[15px]">
						{description}
					</p>
				) : null}
			</div>
			{winner ? (
				<Part title="Winner">
					<div className="rounded-2xl bg-card p-4">
						<EntryAuthor author={winner} />
					</div>
				</Part>
			) : null}
			<MyRound tournament={tournament} />
			{children}
			{leaders.length > 0 && currentRound !== null ? (
				<Part title={`Ahead in the ${rounds[currentRound]?.name ?? "round"}`}>
					<Standings
						label="Players who are ahead now"
						rounds={rounds}
						standings={leaders}
					/>
				</Part>
			) : null}
			<Part title="Rounds">
				<ol className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
					{shown.map((round, i) => (
						<RoundCard
							current={i === currentRound}
							key={round.startsAt}
							last={i === last}
							number={i + 1}
							round={round}
						/>
					))}
				</ol>
			</Part>
			{rewards.length > 0 ? (
				<Part title="Rewards">
					<ul className="grid gap-2 sm:grid-cols-2">
						{rewards.map((tier) => (
							<li
								className="space-y-2 rounded-xl bg-card p-4"
								key={tier.fromPlace}
							>
								<p className="font-medium text-sm">{placesWords(tier)}</p>
								<RewardList rewards={tier.items} />
							</li>
						))}
					</ul>
				</Part>
			) : null}
			<Part title="Who goes on">
				<div className="max-w-prose space-y-2 text-muted-foreground text-sm">
					<p>When a round ends, its players are put in order by these rules:</p>
					<ol className="ml-5 list-decimal space-y-1">
						{TOURNAMENT_TIE_RULES.map((rule) => (
							<li key={rule}>{rule}</li>
						))}
					</ol>
					<p>
						With few players the cut-offs get smaller: a round that has one lets
						at most half of its players through, and at least two always go on.
						A player who is left alone wins at once.
					</p>
				</div>
			</Part>
		</div>
	);
}
