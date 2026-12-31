"use client";

import type { PlayerContractOptions } from "@hype/contracts/player-contracts";
import { TOURNAMENT_LIMITS } from "@hype/contracts/tournaments";
import type { TournamentInput } from "@hype/contracts/tournaments-schemas";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Textarea } from "@hype/ui/components/textarea";
import { useQuery } from "@tanstack/react-query";
import { PlusIcon } from "lucide-react";
import { type ReactNode, useId, useState } from "react";

import { useFormErrors } from "@/hooks/use-form-errors";
import { useMe } from "@/hooks/use-me";
import { useKeptDraft } from "@/hooks/use-session-draft";
import { api } from "@/lib/api-client";
import { draftKey } from "@/lib/form-draft";

import {
	keptTournamentDraft,
	movedRounds,
	type RoundDraft,
	rewardsProblem,
	roundProblem,
	type TournamentDraft,
	tournamentInputOf,
	withRound,
} from "./draft";
import { RewardFields } from "./reward-fields";
import { RoundField } from "./round-field";

function Part({
	actions,
	children,
	note,
	title,
}: {
	actions?: ReactNode;
	children: ReactNode;
	note: string;
	title: string;
}) {
	return (
		<section className="grid gap-3">
			<div className="flex flex-wrap items-end justify-between gap-2">
				<div className="min-w-0 max-w-prose">
					<h3 className="font-medium text-sm">{title}</h3>
					<p className="text-muted-foreground text-sm">{note}</p>
				</div>
				{actions}
			</div>
			{children}
		</section>
	);
}

/** What saving does, under the title. */
function formNote(rounds: readonly RoundDraft[], seen: boolean): string {
	if (rounds.some((round) => round.opened)) {
		return "It is running. Rounds that opened stay as they are; the rest can still change.";
	}
	return seen
		? "It has a date. Players see the change at once."
		: "It stays a draft until you start it. Players see nothing of a draft.";
}

/**
 * Set up a tournament, change one or run one again (/admin/tournaments,
 * #108). A dialog on a computer, a drawer on a phone. Mount it when it opens:
 * the fields start from `start` once.
 */
export function TournamentForm({
	about,
	busy,
	maxQuantity,
	onClose,
	onSave,
	seen,
	start,
	title,
}: {
	/** Names the draft of this form: a new tournament, or a version of one. */
	about: string;
	busy: boolean;
	/** The most of one reward item the viewer may give. */
	maxQuantity: number;
	onClose: () => void;
	/** `saved` drops the draft. */
	onSave: (input: TournamentInput, saved: () => void) => void;
	/** Players can already see it. */
	seen: boolean;
	start: TournamentDraft;
	title: string;
}) {
	const id = useId();
	const nameId = `${id}-name`;
	const descriptionId = `${id}-description`;
	const rewardsId = `${id}-rewards`;
	const roundId = (key: string) => `${id}-round-${key}`;
	const [draft, setDraft] = useState(start);
	// Escape, a click beside the dialog or a refresh keeps what was typed.
	const { data: me } = useMe();
	const clearDraft = useKeptDraft(
		draftKey("staff-tournament", me?.user.id, about),
		draft,
		(kept) => setDraft(keptTournamentDraft(kept))
	);
	/** The round whose fields show; one at a time keeps the form short. */
	const [openRound, setOpenRound] = useState<string | null>(null);
	const form = useFormErrors();
	const options = useQuery({
		queryFn: () =>
			api.get<PlayerContractOptions>("/api/player-contracts/options"),
		queryKey: ["player-contracts", "options"],
	});
	const { rounds } = draft;
	const opened = rounds.filter((round) => round.opened).length;
	const set = (patch: Partial<TournamentDraft>) =>
		setDraft((old) => ({ ...old, ...patch }));
	const setRounds = (next: RoundDraft[]) => {
		set({ rounds: next });
		// The date of one round can also mend the one after it.
		for (const { key } of next) {
			form.clear(roundId(key));
		}
	};
	const send = () => {
		const input = tournamentInputOf(draft);
		if (input) {
			onSave(input, clearDraft);
		}
	};
	const checks = () => ({
		[nameId]: draft.name.trim() ? null : "This field is required.",
		[rewardsId]: rewardsProblem(draft),
		...Object.fromEntries(
			rounds.map(({ key }, i) => [roundId(key), roundProblem(draft, i)])
		),
	});
	return (
		<Dialog onOpenChange={(open) => (open ? undefined : onClose())} open>
			<DialogContent className="sm:max-w-3xl">
				<form
					className="grid gap-6"
					noValidate
					onSubmit={form.onSubmit(send, checks)}
				>
					<DialogHeader>
						<DialogTitle>{title}</DialogTitle>
						<DialogDescription>{formNote(rounds, seen)}</DialogDescription>
					</DialogHeader>
					<div className="grid gap-4">
						<Field>
							<FieldLabel htmlFor={nameId}>Name</FieldLabel>
							<Input
								autoComplete="off"
								id={nameId}
								maxLength={TOURNAMENT_LIMITS.nameMax}
								onChange={(e) => {
									set({ name: e.target.value });
									form.clear(nameId);
								}}
								required
								value={draft.name}
								{...form.invalid(nameId)}
							/>
							{form.error(nameId)}
						</Field>
						<Field>
							<FieldLabel htmlFor={descriptionId}>
								Description (optional)
							</FieldLabel>
							<Textarea
								id={descriptionId}
								maxLength={TOURNAMENT_LIMITS.descriptionMax}
								onChange={(e) => set({ description: e.target.value })}
								rows={2}
								value={draft.description}
							/>
							<FieldDescription>
								The page already tells players how to enter, the rounds and the
								tie rules.
							</FieldDescription>
						</Field>
					</div>
					<Part
						actions={
							opened === 0 ? (
								<div className="flex flex-wrap gap-2">
									<Button
										className="h-10 px-4"
										onClick={() => setRounds(movedRounds(rounds, -1))}
										type="button"
										variant="secondary"
									>
										A week earlier
									</Button>
									<Button
										className="h-10 px-4"
										onClick={() => setRounds(movedRounds(rounds, 1))}
										type="button"
										variant="secondary"
									>
										A week later
									</Button>
								</div>
							) : null
						}
						note="Everyone who plays during the first round is entered. Each round has one task."
						title="Rounds"
					>
						<ol className="grid gap-2">
							{rounds.map((round, i) => (
								<RoundField
									error={form.error(roundId(round.key))}
									id={roundId(round.key)}
									index={i}
									key={round.key}
									last={i === rounds.length - 1}
									onChange={(patch) =>
										setRounds(
											rounds.map((other) =>
												other.key === round.key ? { ...other, ...patch } : other
											)
										)
									}
									onRemove={
										rounds.length > TOURNAMENT_LIMITS.roundsMin
											? () =>
													setRounds(
														rounds.filter(({ key }) => key !== round.key)
													)
											: null
									}
									onToggle={() =>
										setOpenRound(openRound === round.key ? null : round.key)
									}
									open={openRound === round.key}
									options={options.data ?? null}
									problem={roundProblem(draft, i)}
									round={round}
									zone={draft.zone}
								/>
							))}
						</ol>
						{rounds.length < TOURNAMENT_LIMITS.roundsMax &&
						opened < rounds.length ? (
							<Button
								className="h-10 justify-self-start px-4"
								onClick={() => {
									const next = withRound(rounds);
									setRounds(next);
									setOpenRound(next.at(-1)?.key ?? null);
								}}
								type="button"
								variant="secondary"
							>
								<PlusIcon aria-hidden /> Add a round
							</Button>
						) : null}
					</Part>
					<Part
						note="Players get them by themselves when the tournament ends. A place without a reward gets none."
						title="Rewards per place"
					>
						<div id={rewardsId} tabIndex={-1}>
							<RewardFields
								maxQuantity={maxQuantity}
								onChange={(rewards) => {
									set({ rewards });
									form.clear(rewardsId);
								}}
								tiers={draft.rewards}
							/>
						</div>
						{form.error(rewardsId)}
					</Part>
					<DialogFooter>
						<Button
							className="h-10 px-4"
							onClick={() => {
								clearDraft();
								onClose();
							}}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button busy={busy} className="h-10 px-4" type="submit">
							{busy ? "Saving…" : "Save"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
