"use client";

import type { PollView } from "@hype/contracts/forum";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { CheckIcon, LockIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Num } from "@/components/core/num";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { errorMessage } from "@/lib/error-message";
import { percentShares } from "@/lib/format";
import { TAP_AREA } from "@/lib/tap-area";
import { toast } from "@/lib/toast";

type PollOption = PollView["options"][number];

const OPTION_LOOK =
	"flex items-center gap-2 rounded-lg bg-tint px-3 py-2 text-sm max-md:min-h-10";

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
								{mine ? (
									<CheckIcon
										aria-label="Your vote"
										className="size-3.5 shrink-0"
									/>
								) : null}
								<span className="min-w-0 break-words">{o.name}</span>
							</span>
							<span className="shrink-0 text-muted-foreground text-xs tabular-nums">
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

/** The options for a guest while the votes are not theirs to see. */
function ReadOnlyOptions({ options }: { options: PollOption[] }) {
	return (
		<ul className="space-y-1.5">
			{options.map((o) => (
				<li className={OPTION_LOOK} key={o.id}>
					<span className="min-w-0 break-words">{o.name}</span>
				</li>
			))}
		</ul>
	);
}

function VoteForm({
	busy,
	onVote,
	poll,
}: {
	busy: boolean;
	onVote: (optionId: string) => void;
	poll: PollView;
}) {
	const [choice, setChoice] = useState<string | null>(null);
	const form = useRef<HTMLFormElement>(null);
	// An answer picked while the page was still loading counts too.
	useEffect(() => {
		const picked =
			form.current?.querySelector<HTMLInputElement>("input:checked");
		if (picked) {
			setChoice(picked.value);
		}
	}, []);
	return (
		<form
			className="space-y-2"
			onSubmit={(e) => {
				e.preventDefault();
				if (choice) {
					onVote(choice);
				}
			}}
			ref={form}
		>
			<fieldset className="space-y-1.5">
				<legend className="sr-only">{poll.question}</legend>
				{poll.options.map((o) => (
					<label
						className={cn(
							OPTION_LOOK,
							"cursor-pointer transition-colors hover:bg-tint-strong",
							choice === o.id && "bg-tint-strong font-medium"
						)}
						key={o.id}
					>
						<input
							checked={choice === o.id}
							className="shrink-0 accent-foreground"
							name={`poll-${poll.id}`}
							onChange={() => setChoice(o.id)}
							type="radio"
							value={o.id}
						/>
						<span className="min-w-0 break-words">{o.name}</span>
					</label>
				))}
			</fieldset>
			<Button
				busy={busy}
				className={TAP_AREA}
				disabled={!choice}
				size="sm"
				type="submit"
			>
				Vote
			</Button>
		</form>
	);
}

/**
 * The one poll of the site, in a forum thread and in an activity post (#354):
 * the vote form, or the results once the viewer voted or it has ended. A
 * guest sees the results when the server sends them (`resultsHidden`).
 */
export function PollBody({
	heading: Heading = "h2",
	onFailed,
	onVoted,
	poll,
	signedIn,
	voteUrl,
}: {
	/** "p" where a heading has no place, such as in a list of posts. */
	heading?: "h2" | "p";
	/** The vote was refused: the poll may have ended meanwhile. */
	onFailed?: () => void;
	/** The poll with its results. */
	onVoted: (poll: PollView) => void;
	poll: PollView;
	signedIn: boolean;
	/** Takes `{ optionId }` and answers the poll. */
	voteUrl: string;
}) {
	const results = useRef<HTMLDivElement>(null);
	const voted = useRef(false);
	const vote = useMutation({
		mutationFn: (optionId: string) => api.post<PollView>(voteUrl, { optionId }),
		onError: (error) => {
			toast.error(errorMessage(error));
			onFailed?.();
		},
		onSuccess: (next) => {
			toast.success("Vote recorded.");
			voted.current = true;
			onVoted(next);
		},
	});
	// The form goes away with the vote, and the keyboard's place with it: go on
	// from the results.
	useEffect(() => {
		if (poll.myVote === null || !voted.current) {
			return;
		}
		voted.current = false;
		if (document.activeElement === document.body) {
			results.current?.focus();
		}
	}, [poll.myVote]);
	const canVote = signedIn && poll.myVote === null && !poll.expired;
	const closed = poll.resultsHidden ? (
		<ReadOnlyOptions options={poll.options} />
	) : (
		<Results poll={poll} />
	);
	return (
		<>
			<div className="flex flex-wrap items-baseline justify-between gap-2">
				<Heading className="inline-flex min-w-0 items-center gap-1.5 font-medium">
					{poll.expired ? (
						<LockIcon aria-hidden="true" className="size-4 shrink-0" />
					) : null}
					<span className="min-w-0 break-words">Poll: {poll.question}</span>
				</Heading>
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
			{canVote ? (
				<VoteForm
					busy={vote.isPending}
					onVote={(optionId) => vote.mutate(optionId)}
					poll={poll}
				/>
			) : (
				<div
					className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
					ref={results}
					tabIndex={-1}
				>
					{closed}
				</div>
			)}
			{signedIn || poll.expired ? null : (
				<p className="text-muted-foreground text-xs">
					{poll.resultsHidden
						? "Sign in with Steam to vote and see the results."
						: "Sign in with Steam to vote."}
				</p>
			)}
		</>
	);
}
