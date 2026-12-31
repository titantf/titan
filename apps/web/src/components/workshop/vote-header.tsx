"use client";

import { Badge } from "@hype/ui/components/badge";
import {
	EyeIcon,
	ListChecksIcon,
	TicketIcon,
	UsersIcon,
	VoteIcon,
} from "lucide-react";
import type { ComponentType, ReactNode } from "react";

import { CreditsIcon } from "@/components/core/currency-icon";
import { Num } from "@/components/core/num";
import { RelativeTime } from "@/components/site/relative-time";
import { formatCredits } from "@/lib/format";
import { ReviewActions } from "./review-actions";
import { isDecidedResult, ReviewResultAlert } from "./review-result-alert";
import { StatChip, VoteCategoryBadge, VoteStatusBadge } from "./shared";
import type { VoteDetail } from "./types";
import { VoteBetsSwitch } from "./vote-bets-switch";

/**
 * Title, end date and badges, the review toolbar, the review outcome and the
 * banner (nothing when the vote has none).
 */
export function VoteHeader({
	detail,
	onChanged,
}: {
	detail: VoteDetail;
	onChanged: () => void;
}) {
	const { vote } = detail;
	const { id } = vote;
	// Accepted or closed before its end date: that date no longer says when it ends.
	const closedEarly = isDecidedResult(vote.result) && !detail.expired;
	let end: ReactNode = "No end date";
	if (closedEarly) {
		end = "Voting closed";
	} else if (vote.endsAt) {
		end = (
			<RelativeTime
				date={vote.endsAt}
				prefix={detail.expired ? "Ended" : "Ends"}
			/>
		);
	}
	return (
		<>
			<div className="flex flex-wrap items-end justify-between gap-3">
				<div className="min-w-0 space-y-1.5">
					<div className="flex flex-wrap items-center gap-2">
						<h1 className="text-balance font-display font-extrabold text-[clamp(1.75rem,8.6vw,2.5rem)] uppercase leading-[0.95]">
							{vote.title}
						</h1>
						<VoteStatusBadge expired={detail.expired} result={vote.result} />
						<VoteCategoryBadge category={vote.category} />
						{vote.official ? <Badge variant="secondary">Featured</Badge> : null}
						{vote.deleted ? <Badge variant="destructive">Deleted</Badge> : null}
					</div>
					<p className="text-[15px] text-muted-foreground">
						{end} · created <RelativeTime date={vote.createdAt} />
					</p>
				</div>
				<ReviewActions
					apiPath={`/api/workshop/votes/${id}`}
					closeDescription="Closing ends voting. The reason is shown on the vote."
					editHref={`/forum/votes/${id}/edit`}
					noun="vote"
					onChanged={onChanged}
					permissions={detail.permissions}
				>
					{detail.permissions.canSetBets ? (
						<VoteBetsSwitch
							on={detail.bets?.status === "open"}
							onChanged={onChanged}
							voteId={id}
						/>
					) : null}
				</ReviewActions>
			</div>

			<ReviewResultAlert
				accepted={{
					description: "This vote has been reviewed and accepted.",
					title: "Vote passed",
				}}
				closed={{
					lead: "Closed by",
					moderator: "a moderator",
					title: "Vote failed",
				}}
				remarks={vote.remarks}
				result={vote.result}
			/>

			{vote.banner ? (
				// biome-ignore lint/performance/noImgElement: arbitrary user-provided banner hosts
				<img
					alt=""
					className="h-48 w-full rounded-2xl bg-card object-cover"
					height={400}
					src={vote.banner}
					width={1200}
				/>
			) : null}
		</>
	);
}

/** The vote's counters and settings as chips; tickets and payout only when the vote uses them. */
export function VoteStats({ detail }: { detail: VoteDetail }) {
	const { vote, stats } = detail;
	const chips: {
		icon: ComponentType<{ className?: string }>;
		label: string;
		show?: boolean;
		value: ReactNode;
	}[] = [
		{ icon: EyeIcon, label: "Views", value: <Num value={stats.views} /> },
		{ icon: VoteIcon, label: "Votes", value: <Num value={stats.votes} /> },
		{
			icon: UsersIcon,
			label: "Unique voters",
			value: <Num value={stats.uniqueVoters} />,
		},
		{
			icon: TicketIcon,
			label: "Voting tickets",
			show: vote.allowVotingTickets,
			value: <Num value={stats.votingTickets} />,
		},
		{
			icon: CreditsIcon,
			label: "Payout",
			show: vote.maxReward > 0,
			value: `${formatCredits(vote.minReward)} – ${formatCredits(vote.maxReward)}`,
		},
		{
			icon: ListChecksIcon,
			label: "Multiple choices",
			value: vote.allowMultiple ? "Yes" : "No",
		},
	];
	return (
		<div className="flex flex-wrap gap-2">
			{chips
				.filter((chip) => chip.show !== false)
				.map(({ icon: Icon, label, value }) => (
					<StatChip
						icon={<Icon className="size-3" />}
						key={label}
						label={label}
						value={value}
					/>
				))}
		</div>
	);
}
