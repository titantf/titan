import { Badge } from "@hype/ui/components/badge";
import { cn } from "@hype/ui/lib/utils";
import {
	CheckIcon,
	EyeIcon,
	ListChecksIcon,
	TicketIcon,
	TrophyIcon,
	VoteIcon,
} from "lucide-react";
import Link from "next/link";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits, Num } from "@/components/core/num";
import { RelativeTime } from "@/components/site/relative-time";
import { StatusBadge } from "./shared";
import type { VoteCard as VoteCardData } from "./types";

/** Monochrome segment shades (legacy cycled 15 bootstrap colours). */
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
		return <p className="text-muted-foreground text-xs">No Votes Yet</p>;
	}
	return (
		<div className="space-y-1">
			<div className="flex h-1.5 overflow-hidden rounded-full bg-muted">
				{segments.map((s, i) => (
					<div
						className={cn(SHADES[i % SHADES.length])}
						key={s.optionId}
						style={{ width: `${s.percentage}%` }}
						title={`${s.text}: ${s.percentage}%`}
					/>
				))}
			</div>
			<div className="flex flex-wrap gap-x-3 gap-y-0.5 text-muted-foreground text-xs">
				{segments.map((s) => (
					<span className="inline-flex items-center gap-1" key={s.optionId}>
						{s.winner ? <TrophyIcon className="size-3" /> : null}
						<span className="max-w-32 truncate">{s.text}</span>
						<span className="font-mono">{s.percentage}%</span>
					</span>
				))}
			</div>
		</div>
	);
}

export function VoteCard({ vote }: { vote: VoteCardData }) {
	return (
		<Link
			className="group relative flex min-h-40 flex-col justify-end overflow-hidden rounded-xl border bg-card transition-colors hover:bg-tint-strong"
			href={`/votes/${vote.id}`}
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
					{vote.responded ? (
						<Badge title="You voted" variant="secondary">
							<CheckIcon />
							Voted
						</Badge>
					) : null}
					{vote.maxReward > 0 ? (
						<Badge variant="outline">
							<CreditsIcon />
							<Credits cents={vote.minReward} /> –{" "}
							<Credits cents={vote.maxReward} />
						</Badge>
					) : null}
					{vote.allowMultiple ? (
						<Badge title="Multiple choice" variant="outline">
							<ListChecksIcon />
						</Badge>
					) : null}
					{vote.result === "pending" ? null : (
						<StatusBadge result={vote.result} />
					)}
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
						{vote.endsAt ? (
							<RelativeTime
								date={vote.endsAt}
								prefix={vote.expired ? "Expired" : "Ends"}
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
