"use client";

import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import { Label } from "@hype/ui/components/label";
import { RadioGroup, RadioGroupItem } from "@hype/ui/components/radio-group";
import { useMutation } from "@tanstack/react-query";
import { TicketIcon } from "lucide-react";
import { useState } from "react";
import { creditsToastIcon } from "@/components/core/credits-toast";
import { Num } from "@/components/core/num";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { useInvalidateMe } from "@/hooks/use-me";
import { api, newIdempotencyKey } from "@/lib/api-client";
import { formatCredits } from "@/lib/format";
import { toast } from "@/lib/toast";
import { errorMessage } from "./client";
import type { CastVoteResult, VoteDetail } from "./types";

const OPTION_ROW_CLASS =
	"flex items-center gap-3 rounded-lg bg-tint p-3 font-normal";

/**
 * The ballot: pick one option (radio) or several (checkboxes), optionally
 * spend a voting ticket. After a normal vote it turns into the ticket form,
 * or disappears when the player has no tickets.
 */
export function VotingForm({
	detail,
	onVoted,
}: {
	detail: VoteDetail;
	onVoted: () => void;
}) {
	const { vote, me } = detail;
	const responded = me?.responded ?? false;
	const ticketBalance = me?.ticketBalance ?? 0;
	// Legacy UI: tickets are offered once the user has voted normally.
	const canUseTickets =
		vote.allowVotingTickets && responded && ticketBalance > 0;
	const [selected, setSelected] = useState<string[]>([]);
	const [useTicket, setUseTicket] = useState(false);
	const invalidateMe = useInvalidateMe();
	// Kept until a ballot succeeds, so retrying after a network error replays
	// the first attempt instead of failing with ALREADY_VOTED.
	const [attemptKey, setAttemptKey] = useState(newIdempotencyKey);
	const cast = useMutation({
		mutationFn: () =>
			api.post<CastVoteResult>(
				`/api/workshop/votes/${vote.id}/ballots`,
				{ optionIds: selected, ticket: responded || useTicket },
				{ idempotencyKey: attemptKey }
			),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: (res) => {
			setAttemptKey(newIdempotencyKey());
			setSelected([]);
			toast.success(
				res.payout > 0
					? `Thanks for voting! You earned ${formatCredits(res.payout)}.`
					: "Your vote has been counted.",
				{ icon: res.payout > 0 ? creditsToastIcon : undefined }
			);
			invalidateMe();
			onVoted();
		},
	});

	if (!me) {
		return <SteamSignInButton label="Login via Steam to Vote" />;
	}
	if (responded && !canUseTickets) {
		return null;
	}
	return (
		<form
			className="space-y-3"
			onSubmit={(e) => {
				e.preventDefault();
				if (selected.length) {
					cast.mutate();
				}
			}}
		>
			<h2 className="font-medium text-sm">
				{responded ? "Use voting tickets" : "Cast your vote"}
			</h2>
			{vote.allowMultiple ? (
				<div className="grid gap-2">
					{detail.options.map((o) => (
						<Label className={OPTION_ROW_CLASS} key={o.id}>
							<Checkbox
								checked={selected.includes(o.id)}
								onCheckedChange={(checked) =>
									setSelected((s) =>
										checked ? [...s, o.id] : s.filter((x) => x !== o.id)
									)
								}
							/>
							{o.text}
						</Label>
					))}
				</div>
			) : (
				<RadioGroup
					onValueChange={(value) => setSelected([String(value)])}
					value={selected[0] ?? ""}
				>
					{detail.options.map((o) => (
						<Label className={OPTION_ROW_CLASS} key={o.id}>
							<RadioGroupItem value={o.id} />
							{o.text}
						</Label>
					))}
				</RadioGroup>
			)}
			<div className="flex flex-wrap items-center justify-between gap-2">
				<TicketHint
					allowTickets={vote.allowVotingTickets}
					canUseTickets={canUseTickets}
					responded={responded}
					ticketBalance={ticketBalance}
				/>
				{!responded && vote.allowVotingTickets && ticketBalance > 0 ? (
					<Label className="flex items-center gap-2 font-normal text-xs">
						<Checkbox
							checked={useTicket}
							onCheckedChange={(c) => setUseTicket(Boolean(c))}
						/>
						Use a voting ticket instead
					</Label>
				) : null}
				<Button
					disabled={cast.isPending || selected.length === 0}
					type="submit"
				>
					{responded || useTicket ? "Use ticket" : "Vote"}
				</Button>
			</div>
		</form>
	);
}

function TicketHint({
	canUseTickets,
	allowTickets,
	responded,
	ticketBalance,
}: {
	canUseTickets: boolean;
	allowTickets: boolean;
	responded: boolean;
	ticketBalance: number;
}) {
	if (canUseTickets) {
		return (
			<p className="flex items-center gap-1.5 text-muted-foreground text-xs">
				<TicketIcon className="size-3.5" />
				<Num value={ticketBalance} /> voting ticket
				{ticketBalance === 1 ? "" : "s"}. Each selected option uses one ticket
				and counts separately.
			</p>
		);
	}
	if (allowTickets && !responded) {
		return (
			<p className="text-muted-foreground text-xs">
				After voting you can spend voting tickets for extra votes.
			</p>
		);
	}
	return <span />;
}
