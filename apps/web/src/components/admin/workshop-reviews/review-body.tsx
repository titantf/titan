"use client";

// One staff vote in full: what goes live, where the vote stands and the
// buttons. The list and the page of one vote show the same thing (#2002). A
// page that shows what goes live itself takes only the answer.
import type {
	WorkshopReviewDetail,
	WorkshopReviewLine,
} from "@hype/contracts/workshop-reviews";
import { Skeleton } from "@hype/ui/components/skeleton";
import dynamic from "next/dynamic";

import { CaseColumns } from "@/components/admin/kit/case-card";
import { CastVotes, ClosingNote } from "@/components/admin/kit/cast-votes";
import { Person } from "@/components/admin/kit/person";

import { StaffTime } from "@/components/admin/kit/staff-time";
import { VoteProgress } from "./review-bits";
import { DecideForm, VoteForm } from "./review-forms";

/* The parts of the Workshop and the balance pages: not in the list's code. */
const ReviewPreview = dynamic(
	() => import("./review-preview").then((m) => m.ReviewPreview),
	{ loading: () => <Skeleton className="h-64 rounded-xl" /> }
);

export function ReviewBody({
	review,
	votesOpen = false,
}: {
	review: WorkshopReviewDetail;
	/** The votes and reasons stand open from the start. */
	votesOpen?: boolean;
}) {
	return (
		<CaseColumns
			aside={
				<>
					<ReviewFacts review={review} />
					<ReviewAnswer review={review} votesOpen={votesOpen} />
				</>
			}
		>
			<ReviewChanged review={review} />
			<ReviewPreview review={review} />
			{review.note ? (
				<p className="whitespace-pre-wrap break-words rounded-lg bg-tint p-3 text-sm">
					{review.note}
				</p>
			) : null}
		</CaseColumns>
	);
}

/** That it changed since the first votes, and how. */
export function ReviewChanged({
	review: { changedAt, changeNote },
}: {
	review: WorkshopReviewDetail;
}) {
	return changedAt ? (
		<p className="break-words rounded-lg bg-tint px-3 py-2 text-sm">
			Changed <StaffTime date={changedAt} line relative={false} />, which
			cleared the earlier votes.
			{changeNote ? ` ${changeNote}` : ""}
		</p>
	) : null;
}

/** Where the vote stands, the viewer's own answer, and every reason. */
export function ReviewAnswer({
	review,
	votesOpen = false,
}: {
	review: WorkshopReviewDetail;
	/** The votes and reasons stand open from the start. */
	votesOpen?: boolean;
}) {
	return (
		<>
			<VoteProgress review={review} />
			<ClosingNote by={review.decidedBy} note={review.closingNote} />
			<YourAnswer review={review} />
			<CastVotes
				open={votesOpen}
				votes={review.votes.map((vote) => ({
					...vote,
					choice: vote.choice === "accept" ? "Accept" : "Decline",
					tone: vote.choice === "accept" ? "good" : "bad",
				}))}
				waitingOn={review.waitingOn}
			/>
		</>
	);
}

/** What the picture does not say: price, place, and what players think. */
export function ReviewFacts({ review }: { review: WorkshopReviewDetail }) {
	const { creator, edits, lines, playerVote, proposedBy } = review;
	return (
		<>
			{proposedBy && proposedBy.id !== creator?.id ? (
				<Person
					avatar={proposedBy.avatar}
					id={proposedBy.id}
					name={proposedBy.name}
					steamId={proposedBy.steamId}
					sub="Set what goes live"
				/>
			) : null}
			{/* A balance change shows its values as stats already. */}
			{lines.length > 0 && edits.length === 0 ? <Lines lines={lines} /> : null}
			{playerVote ? (
				<p className="text-muted-foreground text-sm tabular-nums">
					Players voted {playerVote.up} for and {playerVote.down} against.
				</p>
			) : null}
		</>
	);
}

/** Each value that goes live, with the one it takes the place of. */
function Lines({ lines }: { lines: WorkshopReviewLine[] }) {
	return (
		<dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
			{lines.map((line) => (
				<div className="contents" key={`${line.label}: ${line.value}`}>
					<dt className="max-w-32 break-words text-muted-foreground">
						{line.label}
					</dt>
					<dd className="whitespace-pre-wrap break-words">
						{line.before === null ? null : (
							<>
								<span className="sr-only">Before: </span>
								<del className="text-muted-foreground">{line.before}</del>
								<span className="sr-only">, after: </span>{" "}
							</>
						)}
						{line.value}
					</dd>
				</div>
			))}
		</dl>
	);
}

/** The buttons of whoever may answer, or why the viewer has none. */
function YourAnswer({ review }: { review: WorkshopReviewDetail }) {
	const { blocked, canDecide, canVote, mine, revision, status } = review;
	const open = status === "open";
	return (
		<>
			{open && blocked ? (
				<p className="break-words rounded-lg bg-warning/15 px-3 py-2 text-sm">
					{blocked}
				</p>
			) : null}
			{open && mine ? (
				<div className="rounded-lg bg-tint px-3 py-2 text-sm">
					<p className="font-medium">This one is yours</p>
					<p className="text-muted-foreground">
						You made this, so other staff decide. You cannot vote on it,
						whatever your role.
					</p>
				</div>
			) : null}
			{/* A new version of the proposal is a new question. */}
			{canVote ? <VoteForm key={`vote-${revision}`} review={review} /> : null}
			{canDecide ? (
				<DecideForm key={`decide-${revision}`} review={review} />
			) : null}
		</>
	);
}
