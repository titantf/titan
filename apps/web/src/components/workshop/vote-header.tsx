"use client";

import { Badge } from "@hype/ui/components/badge";
import {
	EyeIcon,
	ListChecksIcon,
	TicketIcon,
	UsersIcon,
	VoteIcon,
} from "lucide-react";
import type { ComponentType } from "react";

import { CreditsIcon } from "@/components/core/currency-icon";
import { RelativeTime } from "@/components/site/relative-time";
import { formatCredits, formatNumber } from "@/lib/format";

import { ReviewActions } from "./review-actions";
import { ReviewResultAlert } from "./review-result-alert";
import { StatChip } from "./shared";
import type { VoteDetail } from "./types";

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
	return (
		<>
			<div className="flex flex-wrap items-end justify-between gap-3">
				<div className="min-w-0 space-y-1.5">
					<div className="flex flex-wrap items-center gap-2">
						<h1 className="font-display text-[clamp(1.75rem,8.6vw,2.5rem)] leading-[0.95] font-extrabold text-balance uppercase">
							{vote.title}
						</h1>
						{vote.official ? <Badge variant="secondary">Featured</Badge> : null}
						{vote.deleted ? <Badge variant="destructive">Deleted</Badge> : null}
					</div>
					<p className="text-muted-foreground text-[15px]">
						{vote.endsAt ? (
							<RelativeTime
								date={vote.endsAt}
								prefix={detail.expired ? "Ended" : "Ends"}
							/>
						) : (
							"No end date"
						)}{" "}
						· created <RelativeTime date={vote.createdAt} />
					</p>
				</div>
				<ReviewActions
					apiPath={`/api/workshop/votes/${id}`}
					closeDescription="Closing ends voting. The reason is shown on the vote."
					editHref={`/votes/${id}/edit`}
					noun="vote"
					onChanged={onChanged}
					permissions={detail.permissions}
				/>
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
					className="bg-card h-48 w-full rounded-2xl object-cover"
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
		value: string;
	}[] = [
		{ icon: EyeIcon, label: "Views", value: formatNumber(stats.views) },
		{ icon: VoteIcon, label: "Votes", value: formatNumber(stats.votes) },
		{
			icon: UsersIcon,
			label: "Unique voters",
			value: formatNumber(stats.uniqueVoters),
		},
		{
			icon: TicketIcon,
			label: "Voting tickets",
			show: vote.allowVotingTickets,
			value: formatNumber(stats.votingTickets),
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
