"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { CheckIcon, LockIcon } from "lucide-react";
import { useState } from "react";
import { Num } from "@/components/core/num";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { errorMessage } from "@/lib/error-message";
import { percentShares } from "@/lib/format";
import { toast } from "@/lib/toast";
import type { PollView } from "./types";

function Results({ poll }: { poll: PollView }) {
	const max = Math.max(1, ...poll.options.map((o) => o.votes));
	// Rounded together so the column always sums to 100 %.
	const shares = percentShares(poll.options.map((o) => o.votes));
	return (
		<ul className="space-y-2">
			{poll.options.map((o, i) => {
				const pct = shares[i] ?? 0;
				const mine = poll.myVote === o.id;
				return (
					<li className="space-y-1" key={o.id}>
						<div className="flex items-center justify-between gap-3 text-sm">
							<span
								className={cn(
									"inline-flex min-w-0 items-center gap-1.5",
									mine && "font-medium"
								)}
							>
								{mine ? <CheckIcon className="size-3.5 shrink-0" /> : null}
								<span className="truncate">{o.name}</span>
							</span>
							<span className="shrink-0 font-mono text-muted-foreground text-xs tabular-nums">
								<Num value={o.votes} /> · {pct}%
							</span>
						</div>
						<div className="h-1.5 overflow-hidden rounded-full bg-muted">
							<div
								className={cn(
									"h-full rounded-full",
									o.votes === max ? "bg-foreground" : "bg-foreground/40"
								)}
								style={{ width: `${pct}%` }}
							/>
						</div>
					</li>
				);
			})}
		</ul>
	);
}

/** Thread poll: vote form, or results (if voted, signed out or expired). */
export function PollCard({
	threadId,
	poll,
	signedIn,
	onVoted,
}: {
	threadId: string;
	poll: PollView;
	signedIn: boolean;
	onVoted: (poll: PollView) => void;
}) {
	const [choice, setChoice] = useState<string | null>(null);
	const vote = useMutation({
		mutationFn: (optionId: string) =>
			api.post<PollView>(`/api/forum/threads/${threadId}/poll/vote`, {
				optionId,
			}),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: (next) => {
			toast.success("Vote recorded.");
			onVoted(next);
		},
	});
	const showResults = !signedIn || poll.myVote !== null || poll.expired;

	return (
		<section className="space-y-3 rounded-2xl bg-card p-4">
			<div className="flex flex-wrap items-baseline justify-between gap-2">
				<h2 className="inline-flex items-center gap-1.5 font-medium">
					{poll.expired ? <LockIcon className="size-4" /> : null}
					Poll: {poll.question}
				</h2>
				<span className="text-muted-foreground text-xs">
					{poll.expiresAt ? (
						<>
							{poll.expired ? "expired " : "expires "}
							<RelativeTime date={poll.expiresAt} withTitle />
						</>
					) : (
						"never expires"
					)}
					{" · "}
					{poll.totalVotes} {poll.totalVotes === 1 ? "vote" : "votes"}
				</span>
			</div>
			{showResults ? (
				<>
					<Results poll={poll} />
					{signedIn ? null : (
						<p className="text-muted-foreground text-xs">
							Sign in with Steam to vote.
						</p>
					)}
				</>
			) : (
				<form
					className="space-y-2"
					onSubmit={(e) => {
						e.preventDefault();
						if (choice) {
							vote.mutate(choice);
						}
					}}
				>
					<fieldset className="space-y-1.5">
						<legend className="sr-only">{poll.question}</legend>
						{poll.options.map((o) => (
							<label
								className={cn(
									"flex cursor-pointer items-center gap-2 rounded-lg bg-tint px-3 py-2 text-sm transition-colors hover:bg-tint-strong",
									choice === o.id && "bg-tint-strong font-medium"
								)}
								key={o.id}
							>
								<input
									checked={choice === o.id}
									className="accent-foreground"
									name="poll-option"
									onChange={() => setChoice(o.id)}
									type="radio"
									value={o.id}
								/>
								{o.name}
							</label>
						))}
					</fieldset>
					<Button disabled={!choice || vote.isPending} size="sm" type="submit">
						Vote
					</Button>
				</form>
			)}
		</section>
	);
}
