"use client";

import type { SetVoteResult, VoteValue } from "@hype/contracts/workshop-social";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { ArrowBigDownIcon, ArrowBigUpIcon } from "lucide-react";
import { Num } from "@/components/core/num";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { countLabel, formatNumber } from "@/lib/format";
import { toastSignedOut } from "@/lib/signed-out";
import { useSharedChoice } from "./shared-choice";
import { socialErrorToast } from "./social-feedback";

export interface VoteState {
	downvotes: number;
	myVote: VoteValue;
	upvotes: number;
}

const OWN = "You cannot vote on your own submission";

/** Counters after the viewer's vote goes `from` → `to` (optimistic). */
function moved(state: VoteState, to: VoteValue): VoteState {
	const from = state.myVote;
	return {
		downvotes: Math.max(
			0,
			state.downvotes + (to === -1 ? 1 : 0) - (from === -1 ? 1 : 0)
		),
		myVote: to,
		upvotes: Math.max(
			0,
			state.upvotes + (to === 1 ? 1 : 0) - (from === 1 ? 1 : 0)
		),
	};
}

const markOf = ({ downvotes, myVote, upvotes }: VoteState) =>
	`${myVote}:${upvotes}:${downvotes}`;

/**
 * The viewer's vote on a submission: saved with an idempotent
 * PUT { value }, shown at once and rolled back if the server refuses.
 * Pressing the arrow that is already pressed takes the vote back.
 */
export function useVote(
	submissionId: string,
	initial: VoteState,
	path = `/api/workshop/submissions/${submissionId}/vote`
) {
	const { data: me } = useMe();
	const [state, setState] = useSharedChoice({
		initial,
		mark: markOf(initial),
		queryKey: ["vote", path],
	});
	const mutation = useMutation({
		mutationFn: (value: VoteValue) => api.put<SetVoteResult>(path, { value }),
		onError: (error, _value, previous) => {
			if (previous) {
				setState(previous as VoteState);
			}
			socialErrorToast(error);
		},
		onMutate: (value) => {
			const previous = state;
			setState(moved(state, value));
			return previous;
		},
		onSuccess: (data) =>
			setState({
				downvotes: data.downvotes,
				myVote: data.myVote,
				upvotes: data.upvotes,
			}),
	});
	const cast = (value: 1 | -1) => {
		if (!me) {
			toastSignedOut();
			return;
		}
		// Not disabled while saving (the button keeps focus): one at a time.
		if (!mutation.isPending) {
			mutation.mutate(state.myVote === value ? 0 : value);
		}
	};
	return { cast, state };
}

/**
 * Up arrow, score, down arrow. The pressed arrow is filled and tinted
 * (success for up, destructive for down) and says so with `aria-pressed`,
 * so the state never depends on colour alone.
 */
export function VoteControl({
	submissionId,
	initial,
	own = false,
	ownText = OWN,
	path,
	className,
}: {
	submissionId: string;
	initial: VoteState;
	/** The viewer's own submission: shown, not votable. */
	own?: boolean;
	/** Why the arrows of an own one do nothing. */
	ownText?: string;
	/** Where the vote is saved, when it is not on a submission. */
	path?: string;
	className?: string;
}) {
	const { cast, state } = useVote(submissionId, initial, path);
	const score = state.upvotes - state.downvotes;
	return (
		// biome-ignore lint/a11y/useSemanticElements: a fieldset would add a border and legend to a three-control pill
		<div
			aria-label={`Votes: ${formatNumber(state.upvotes)} up, ${formatNumber(state.downvotes)} down`}
			className={cn("inline-flex items-center rounded-lg bg-tint", className)}
			role="group"
		>
			<Button
				aria-label="Upvote"
				aria-pressed={state.myVote === 1}
				className="aria-pressed:bg-success/15 aria-pressed:text-success"
				disabled={own}
				onClick={() => cast(1)}
				size="icon-sm"
				title={own ? ownText : undefined}
				variant="ghost"
			>
				<ArrowBigUpIcon
					className={cn("size-4", state.myVote === 1 && "fill-current")}
				/>
			</Button>
			<span
				className={cn(
					"min-w-7 px-0.5 text-center font-semibold text-sm tabular-nums",
					state.myVote === 1 && "text-success",
					state.myVote === -1 && "text-destructive"
				)}
				title={countLabel(score, "point")}
			>
				<Num value={score} />
			</span>
			<Button
				aria-label="Downvote"
				aria-pressed={state.myVote === -1}
				className="aria-pressed:bg-destructive/15 aria-pressed:text-destructive"
				disabled={own}
				onClick={() => cast(-1)}
				size="icon-sm"
				title={own ? ownText : undefined}
				variant="ghost"
			>
				<ArrowBigDownIcon
					className={cn("size-4", state.myVote === -1 && "fill-current")}
				/>
			</Button>
		</div>
	);
}
