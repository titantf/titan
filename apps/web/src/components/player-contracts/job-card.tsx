// One contract as the Player bounties board shows it; the designer's preview renders
// the same card from the draft, so the author sees exactly what players see.
import { playerContractBonusCents } from "@hype/contracts/player-contract-rules";
import type { PlayerContractSummary } from "@hype/contracts/player-contracts";
import { Badge } from "@hype/ui/components/badge";
import { cn } from "@hype/ui/lib/utils";
import { ClockIcon, TimerIcon, UsersIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { CreditsIcon } from "@/components/core/currency-icon";
import { PlayerPicture } from "@/components/player/player-picture";
import { ReadFlairName } from "@/components/player/read-flair-name";
import { PlayerBadges } from "@/components/player/row-badges";
import { RelativeTime } from "@/components/site/relative-time";

import { boardEnd, dollars, runLimitLabel, STATUS_LABEL } from "./format";
import { RewardChips } from "./reward-chips";
import { TaskText } from "./task-text";

export type JobCardData = Pick<
	PlayerContractSummary,
	| "author"
	| "description"
	| "endsAt"
	| "itemRewards"
	| "name"
	| "rewardCents"
	| "runLimitHours"
	| "slots"
	| "slotsLeft"
	| "status"
	| "tasks"
> & { id?: string };

function Fact({ children, icon }: { children: ReactNode; icon: ReactNode }) {
	return (
		<span className="inline-flex items-center gap-1 text-muted-foreground text-xs">
			{icon}
			{children}
		</span>
	);
}

/** The end of a live contract; one that is over has its status badge alone. */
function endText(job: JobCardData): ReactNode {
	const end = boardEnd(job);
	if (end) {
		return (
			<>
				ends <RelativeTime date={end} />
			</>
		);
	}
	return job.status === "pending" ? "not live yet" : null;
}

export function JobCard({
	className,
	endsLabel,
	job,
}: {
	className?: string;
	/** Shown instead of the end time (the designer: "Ends 7 days after approval"). */
	endsLabel?: string;
	job: JobCardData;
}) {
	const bonusCents = playerContractBonusCents(job.tasks);
	const ends = endsLabel ?? endText(job);
	const body = (
		<div
			className={cn(
				"flex h-full flex-col gap-3 rounded-xl bg-card p-4 transition-colors",
				job.id && "hover:bg-tint-strong",
				className
			)}
		>
			<div className="flex items-start justify-between gap-3">
				<div className="min-w-0 space-y-1">
					<h2 className="truncate font-semibold text-base">
						{job.name || "Untitled contract"}
					</h2>
					<div className="flex items-center gap-1.5 text-muted-foreground text-xs">
						<PlayerPicture className="size-4" player={job.author} />
						<span className="truncate">
							by{" "}
							<ReadFlairName steamId={job.author.steamId}>
								{job.author.name}
							</ReadFlairName>
						</span>
						<PlayerBadges steamId={job.author.steamId} />
					</div>
				</div>
				<div className="shrink-0 text-right">
					{job.rewardCents > 0 || job.itemRewards.length === 0 ? (
						<p className="flex items-center justify-end gap-1.5 font-display font-extrabold text-2xl leading-none">
							<CreditsIcon className="size-6" />
							{dollars(job.rewardCents)}
							<span className="sr-only"> credits</span>
						</p>
					) : (
						<p className="font-display font-extrabold text-2xl leading-none">
							Items
						</p>
					)}
					<p className="text-muted-foreground text-xs">per completion</p>
					{bonusCents > 0 ? (
						<p className="text-muted-foreground text-xs">
							up to{" "}
							<CurrencyAmount amount={bonusCents} currency="credits" sign="+" />{" "}
							in bonuses
						</p>
					) : null}
				</div>
			</div>
			<RewardChips rewards={job.itemRewards} />
			{job.description ? (
				<p className="line-clamp-2 text-muted-foreground text-sm">
					{job.description}
				</p>
			) : null}
			<ul className="space-y-1.5">
				{job.tasks.map((t, i) => (
					<li
						className="rounded-md bg-muted/60 px-2.5 py-1.5 text-sm"
						// biome-ignore lint/suspicious/noArrayIndexKey: tasks have no id and keep their order
						key={i}
					>
						<TaskText task={t} />
					</li>
				))}
			</ul>
			<div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1">
				<Fact icon={<UsersIcon className="size-3.5" />}>
					{job.slotsLeft} of {job.slots} left
				</Fact>
				<Fact icon={<TimerIcon className="size-3.5" />}>
					{runLimitLabel(job.runLimitHours)} per run
				</Fact>
				{ends ? (
					<Fact icon={<ClockIcon className="size-3.5" />}>{ends}</Fact>
				) : null}
				{job.status === "live" ? null : (
					<Badge variant="secondary">{STATUS_LABEL[job.status]}</Badge>
				)}
			</div>
		</div>
	);
	return job.id ? (
		<Link className="block h-full" href={`/workshop/contracts/${job.id}`}>
			{body}
		</Link>
	) : (
		body
	);
}
