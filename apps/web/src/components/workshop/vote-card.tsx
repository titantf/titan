"use client";

import { Badge } from "@hype/ui/components/badge";
import {
	CheckIcon,
	EyeIcon,
	ListChecksIcon,
	TicketIcon,
	VoteIcon,
} from "lucide-react";
import Link from "next/link";
import { Credits, Num } from "@/components/core/num";
import { RelativeTime } from "@/components/site/relative-time";
import { NewHere } from "@/components/site/section-visit";
import { isDecidedResult } from "./review-result-alert";
import { VoteCategoryBadge, VoteStatusBadge } from "./shared";
import type { VoteCard as VoteCardData } from "./types";
import { useOwnBallot } from "./use-own-ballot";
import { PlaceTrophy, placeBar, podiumPlaces, topOptions } from "./vote-podium";

/**
 * Segment shades off the podium (legacy cycled 15 bootstrap colours); the
 * top three take gold, silver and bronze.
 */
const SHADES = [
	"bg-foreground",
	"bg-foreground/70",
	"bg-foreground/50",
	"bg-foreground/35",
	"bg-foreground/20",
];

export function Distribution({
	segments,
}: {
	segments: NonNullable<VoteCardData["distribution"]>;
}) {
	if (segments.length === 0) {
		return <p className="text-muted-foreground text-xs">No votes yet</p>;
	}
	// Percentages share one total, so equal counts rank equal here too.
	const places = podiumPlaces(
		segments.map((s) => ({ id: s.optionId, value: s.percentage }))
	);
	const { more, shown } = topOptions(segments);
	return (
		<div className="space-y-1">
			<div className="flex h-1.5 overflow-hidden rounded-full bg-muted">
				{segments.map((s, i) => (
					<div
						className={placeBar(
							places.get(s.optionId),
							SHADES[i % SHADES.length] ?? "bg-foreground/20"
						)}
						key={s.optionId}
						style={{ width: `${s.percentage}%` }}
						title={`${s.text}: ${s.percentage}%`}
					/>
				))}
			</div>
			<div className="flex flex-wrap gap-x-3 gap-y-0.5 text-muted-foreground text-xs">
				{shown.map((s) => (
					<span
						className="inline-flex min-w-0 max-w-full items-center gap-1"
						key={s.optionId}
					>
						<PlaceTrophy className="size-3" place={places.get(s.optionId)} />
						<span className="min-w-0 truncate">{s.text}</span>
						<span className="tabular-nums">{s.percentage}%</span>
					</span>
				))}
				{more > 0 ? (
					<span>
						and <Num value={more} /> more
					</span>
				) : null}
			</div>
		</div>
	);
}

export function VoteCard({ vote: sent }: { vote: VoteCardData }) {
	const vote = useOwnBallot(sent);
	// Accepted or closed before its end date: that date no longer says when it ends.
	const closedEarly = isDecidedResult(vote.result) && !vote.expired;
	return (
		<Link
			className="group relative flex min-h-40 flex-col justify-end overflow-hidden rounded-xl bg-card transition-colors hover:bg-tint-strong"
			href={`/forum/votes/${vote.id}`}
		>
			{vote.banner ? (
				// biome-ignore lint/performance/noImgElement: arbitrary user-provided banner hosts
				<img
					alt=""
					className="absolute inset-0 size-full object-cover opacity-30 transition-opacity group-hover:opacity-40"
					height={360}
					src={vote.banner}
					width={640}
				/>
			) : null}
			<div className="absolute inset-0 bg-gradient-to-t from-background via-background/80 to-transparent" />
			<div className="relative space-y-2 p-4">
				<div className="flex flex-wrap items-center gap-1">
					<NewHere id={vote.id} />
					{vote.responded ? (
						<Badge title="You voted" variant="secondary">
							<CheckIcon />
							Voted
						</Badge>
					) : null}
					{vote.maxReward > 0 ? (
						<Badge variant="outline">
							<Credits cents={vote.minReward} /> –{" "}
							<Credits cents={vote.maxReward} />
						</Badge>
					) : null}
					{vote.allowMultiple ? (
						<Badge title="Multiple choice" variant="outline">
							<ListChecksIcon />
						</Badge>
					) : null}
					{vote.quiz ? (
						<Badge title="One option is the correct answer" variant="outline">
							Quiz
							{vote.quiz.reward > 0 ? (
								<>
									{" "}
									<Credits cents={vote.quiz.reward} />
								</>
							) : null}
						</Badge>
					) : null}
					<VoteStatusBadge expired={vote.expired} result={vote.result} />
					<VoteCategoryBadge category={vote.category} />
					{vote.deleted ? <Badge variant="destructive">Deleted</Badge> : null}
					{vote.tags.slice(0, 3).map((t) => (
						<Badge key={t} variant="secondary">
							{t}
						</Badge>
					))}
				</div>
				<h3 className="line-clamp-2 font-semibold leading-snug">
					{vote.title}
				</h3>
				<div className="flex flex-wrap items-center gap-3 text-muted-foreground text-xs">
					<span className="inline-flex items-center gap-1">
						<EyeIcon className="size-3" />
						<Num value={vote.views} />
					</span>
					<span className="inline-flex items-center gap-1">
						<VoteIcon className="size-3" />
						<Num value={vote.votes} />
					</span>
					{vote.allowVotingTickets ? (
						<span className="inline-flex items-center gap-1">
							<TicketIcon className="size-3" />
							<Num value={vote.votingTickets} />
						</span>
					) : null}
					<span className="ml-auto">
						{vote.endsAt && !closedEarly ? (
							<RelativeTime
								date={vote.endsAt}
								prefix={vote.expired ? "Ended" : "Ends"}
							/>
						) : (
							<RelativeTime date={vote.createdAt} prefix="Asked" />
						)}
					</span>
				</div>
				{vote.distribution ? (
					<Distribution segments={vote.distribution} />
				) : null}
			</div>
		</Link>
	);
}
