"use client";

import {
	cutWords,
	placesWords,
	type RoundState,
	TOURNAMENT_PAGE,
	type TournamentStatus,
} from "@hype/contracts/tournaments";
import type {
	StaffTournament,
	TournamentRound,
} from "@hype/contracts/tournaments-schemas";
import { Button } from "@hype/ui/components/button";
import Link from "next/link";
import { useState } from "react";

import { StatusPill, type Tone } from "@/components/admin/kit/status-pill";
import { ConfirmButton } from "@/components/core/confirm-button";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { countLabel, formatNumber } from "@/lib/format";
import { formatViewerDateTime } from "@/lib/utc";

const STATUS: Record<TournamentStatus, { label: string; tone: Tone }> = {
	cancelled: { label: "Cancelled", tone: "neutral" },
	draft: { label: "Draft", tone: "wait" },
	ended: { label: "Ended", tone: "neutral" },
	running: { label: "Running", tone: "good" },
	scheduled: { label: "Has a date", tone: "accent" },
};

const ROUND: Record<RoundState, string> = {
	counting: "Being counted",
	done: "Counted",
	open: "Open now",
	upcoming: "Not open yet",
};

const roundResult = ({ advanced, entered, state }: TournamentRound): string =>
	entered === null
		? ROUND[state]
		: `${countLabel(entered, "player")} played, ${formatNumber(advanced ?? 0)} went on`;

function Rounds({ rounds }: { rounds: StaffTournament["rounds"] }) {
	return (
		<ol className="grid gap-2">
			{rounds.map((round, i) => (
				<li
					className="grid gap-0.5 rounded-lg bg-tint p-3 text-muted-foreground text-xs"
					key={round.startsAt}
				>
					<span className="font-medium text-foreground text-sm">
						{i + 1}. {round.name}
					</span>
					<span>
						{formatViewerDateTime(round.startsAt)} to{" "}
						{formatViewerDateTime(round.endsAt)}
					</span>
					<span>{round.task}</span>
					<span>{cutWords(round.keep, i === rounds.length - 1)}</span>
					<span>{roundResult(round)}</span>
				</li>
			))}
		</ol>
	);
}

/** The players, the winner and how the rewards went, in one line. */
function progressLine({
	paid,
	players,
	rewardsPaid,
	skipped,
	status,
	winner,
}: StaffTournament): string {
	const parts = [countLabel(players, "player")];
	if (status === "ended") {
		parts.push(winner ? `${winner.name} won` : "nobody won");
		parts.push(
			rewardsPaid
				? `${countLabel(paid, "reward")} given`
				: "rewards are being given"
		);
	}
	if (skipped > 0) {
		parts.push(
			`${countLabel(skipped, "place")} got none (banned, deleted or left out)`
		);
	}
	return parts.join(", ");
}

export interface RowActions {
	onCancel: (reason: string) => unknown;
	onDelete: () => void;
	onEdit: () => void;
	onRepeat: () => void;
	onStart: () => void;
}

/** One tournament in the staff list with everything staff can do (#108). */
export function TournamentRow({
	busy,
	onCancel,
	onDelete,
	onEdit,
	onRepeat,
	onStart,
	tournament,
}: RowActions & { busy: boolean; tournament: StaffTournament }) {
	const [showRounds, setShowRounds] = useState(false);
	const { id, name, rewards, rounds, status } = tournament;
	const { label, tone } = STATUS[status];
	const draft = status === "draft";
	const live = status === "scheduled" || status === "running";
	const [first] = rounds;
	const last = rounds.at(-1);
	return (
		<li className="grid gap-3 rounded-2xl bg-card p-4">
			<div className="flex flex-wrap items-center gap-2">
				<h3 className="break-words font-medium text-sm">{name}</h3>
				<StatusPill tone={tone}>{label}</StatusPill>
				{draft ? null : (
					<span className="text-muted-foreground text-xs">
						{progressLine(tournament)}
					</span>
				)}
			</div>
			<div className="space-y-1 text-muted-foreground text-xs">
				{first && last ? (
					<p>
						{countLabel(rounds.length, "round")},{" "}
						{formatViewerDateTime(first.startsAt)} to{" "}
						{formatViewerDateTime(last.endsAt)}
					</p>
				) : null}
				{rewards.length === 0 ? (
					<p>No rewards</p>
				) : (
					rewards.map((tier) => (
						<p key={tier.fromPlace}>
							{placesWords(tier)}:{" "}
							{tier.items.map((item) => item.label).join(", ")}
						</p>
					))
				)}
			</div>
			<div className="flex flex-wrap items-center gap-2">
				{draft ? (
					<ConfirmButton
						busy={busy}
						className="h-10 px-4"
						confirmLabel="Start"
						description={`Players see it from now on. The first round opens by itself on ${first ? formatViewerDateTime(first.startsAt) : "its date"}.`}
						label={`Start ${name}`}
						onConfirm={onStart}
						size="default"
						title={`Start ${name}?`}
						variant="default"
					>
						Start
					</ConfirmButton>
				) : null}
				{draft || live ? (
					<Button
						aria-label={`Edit ${name}`}
						className="h-10 px-4"
						onClick={onEdit}
						variant="secondary"
					>
						Edit
					</Button>
				) : (
					<Button
						aria-label={`Run ${name} again`}
						className="h-10 px-4"
						onClick={onRepeat}
						variant="secondary"
					>
						Run again
					</Button>
				)}
				<Button
					aria-expanded={showRounds}
					className="h-10 px-4"
					onClick={() => setShowRounds(!showRounds)}
					variant="secondary"
				>
					{showRounds ? "Hide rounds" : "Show rounds"}
				</Button>
				{live || status === "ended" ? (
					<Button
						className="h-10 px-4"
						nativeButton={false}
						render={
							<Link href={{ pathname: TOURNAMENT_PAGE, query: { id } }} />
						}
						variant="outline"
					>
						Open page
					</Button>
				) : null}
				{live ? (
					<ReasonDialog
						confirmLabel="Cancel the tournament"
						description="The round that is open closes now. There is no winner and nobody gets a reward. Players who are still in it are told."
						destructive
						onConfirm={onCancel}
						title={`Cancel ${name}?`}
						trigger={
							<Button
								aria-label={`Cancel ${name}`}
								busy={busy}
								className="h-10 px-4"
								variant="outline"
							>
								Cancel
							</Button>
						}
					/>
				) : null}
				{draft ? (
					<ConfirmButton
						busy={busy}
						className="h-10 px-4"
						confirmLabel="Delete"
						description="The draft is gone for good. Players never saw it."
						destructive
						label={`Delete ${name}`}
						onConfirm={onDelete}
						size="default"
						title={`Delete ${name}?`}
						variant="outline"
					>
						Delete
					</ConfirmButton>
				) : null}
			</div>
			{showRounds ? <Rounds rounds={rounds} /> : null}
		</li>
	);
}
