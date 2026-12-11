"use client";

import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Prose } from "@/components/site/prose";
import { RelativeTime } from "@/components/site/relative-time";
import { CommentsSection } from "./client";
import { AuthorChip, TagList } from "./shared";
import type { CommentPage, VoteDetail } from "./types";
import { useWorkshopDetail } from "./use-workshop-detail";
import { VoteHeader, VoteStats } from "./vote-header";
import { Results } from "./vote-results";
import { VotingForm } from "./vote-voting-form";

/**
 * A workshop vote page. Votes with more than 10 options use two columns
 * (details and discussion beside the ballot and results).
 */
export function VoteDetailView({
	initial,
	initialComments,
}: {
	initial: VoteDetail;
	initialComments: CommentPage | null;
}) {
	const { id } = initial.vote;
	const { detail, refresh } = useWorkshopDetail({
		id,
		initial,
		kind: "vote",
		path: `/api/workshop/votes/${id}`,
	});

	const { vote } = detail;
	const wide = detail.options.length > 10;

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
			<AlertTitle>Vote {detail.expired ? "Expired" : "Closed"}</AlertTitle>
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
	const discussion = (
		<CommentsSection
			count={detail.commentCount}
			initial={initialComments}
			onPosted={refresh}
			path={`/api/workshop/votes/${id}/comments`}
		/>
	);

	return (
		<div className="space-y-6">
			<VoteHeader detail={detail} onChanged={refresh} />
			<VoteStats detail={detail} />

			{wide ? (
				<div className="grid gap-8 lg:grid-cols-2">
					<div className="space-y-6">
						{details}
						{discussion}
					</div>
					<div className="space-y-6">
						{voting}
						<Results detail={detail} />
					</div>
				</div>
			) : (
				<div className="max-w-3xl space-y-6">
					{details}
					{voting}
					<Results detail={detail} />
					{discussion}
				</div>
			)}
		</div>
	);
}
