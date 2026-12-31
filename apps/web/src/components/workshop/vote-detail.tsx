"use client";

import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Prose } from "@/components/site/prose";
import { RelativeTime } from "@/components/site/relative-time";
import { PageThread } from "@/components/social/page-thread";
import { AuthorChip, TagList } from "./shared";
import type { VoteDetail } from "./types";
import { useWorkshopDetail } from "./use-workshop-detail";
import { VoteBets } from "./vote-bets";
import { VoteColumns } from "./vote-columns";
import { VoteHeader, VoteStats } from "./vote-header";
import { VoteQuiz } from "./vote-quiz";
import { Results } from "./vote-results";
import { VotingForm } from "./vote-voting-form";

/**
 * A workshop vote page. Votes with more than 10 options use two columns on a
 * desktop (details and discussion beside the ballot and results).
 */
export function VoteDetailView({ initial }: { initial: VoteDetail }) {
	const { id } = initial.vote;
	const { detail, refresh } = useWorkshopDetail({
		id,
		initial,
		kind: "vote",
		path: `/api/workshop/votes/${id}`,
	});

	const { vote } = detail;

	const details = (
		<section className="space-y-3">
			{vote.descriptionHtml ? <Prose html={vote.descriptionHtml} /> : null}
			<div className="flex flex-wrap items-center justify-between gap-3">
				<AuthorChip
					author={vote.author}
					subtitle={<RelativeTime date={vote.createdAt} prefix="Asked" />}
				/>
				<TagList tags={vote.tags} />
			</div>
		</section>
	);
	const voting = detail.votingOpen ? (
		<VotingForm detail={detail} onVoted={refresh} />
	) : (
		<Alert>
			<AlertTitle>Vote {detail.expired ? "Ended" : "Closed"}</AlertTitle>
			<AlertDescription>
				{detail.expired && vote.endsAt ? (
					<>
						<RelativeTime date={vote.endsAt} prefix="Voting ended" />.
					</>
				) : (
					"This vote no longer accepts responses."
				)}
			</AlertDescription>
		</Alert>
	);
	const bets = <VoteBets detail={detail} onChanged={refresh} />;
	const discussion = <PageThread closed={vote.deleted} id={id} type="vote" />;

	return (
		<div className="space-y-6">
			<VoteHeader detail={detail} onChanged={refresh} />
			<VoteStats detail={detail} />

			<VoteColumns
				ballot={
					<>
						{voting}
						<VoteQuiz quiz={detail.quiz} />
						{bets}
						<Results detail={detail} />
					</>
				}
				details={details}
				discussion={discussion}
				wide={detail.options.length > 10}
			/>
		</div>
	);
}
