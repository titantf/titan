// One job as the Player Jobs board shows it; the designer's preview renders
// the same card from the draft, so the author sees exactly what players see.
import type { PlayerContractSummary } from "@hype/contracts/player-contracts";
import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { Badge } from "@hype/ui/components/badge";
import { cn } from "@hype/ui/lib/utils";
import { ClockIcon, TimerIcon, UsersIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { CreditsIcon } from "@/components/core/currency-icon";
import { RelativeTime } from "@/components/site/relative-time";
import { smallAvatar } from "@/lib/avatar";

import { dollars, runLimitLabel, STATUS_LABEL, taskSentence } from "./format";

export type JobCardData = Pick<
	PlayerContractSummary,
	| "author"
	| "description"
	| "endsAt"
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
		<span className="text-muted-foreground inline-flex items-center gap-1 text-xs">
			{icon}
			{children}
		</span>
	);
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
	const body = (
		<div
			className={cn(
				"bg-card flex h-full flex-col gap-3 rounded-xl p-4 transition-colors",
				job.id && "hover:bg-tint-strong",
				className
			)}
		>
			<div className="flex items-start justify-between gap-3">
				<div className="min-w-0 space-y-1">
					<h2 className="truncate text-base font-semibold">
						{job.name || "Untitled job"}
					</h2>
					<div className="text-muted-foreground flex items-center gap-1.5 text-xs">
						<Avatar className="size-4">
							<AvatarImage alt="" src={smallAvatar(job.author.avatar)} />
							<ClassAvatarFallback seed={job.author.name} />
						</Avatar>
						<span className="truncate">by {job.author.name}</span>
					</div>
				</div>
				<div className="shrink-0 text-right">
					<p className="font-display flex items-center justify-end gap-1.5 text-2xl leading-none font-extrabold">
						<CreditsIcon className="size-6" />
						{dollars(job.rewardCents)}
						<span className="sr-only"> credits</span>
					</p>
					<p className="text-muted-foreground text-xs">per completion</p>
				</div>
			</div>
			{job.description ? (
				<p className="text-muted-foreground line-clamp-2 text-sm">
					{job.description}
				</p>
			) : null}
			<ul className="space-y-1.5">
				{job.tasks.map((t, i) => (
					<li
						className="bg-muted/60 rounded-md px-2.5 py-1.5 text-sm"
						// biome-ignore lint/suspicious/noArrayIndexKey: tasks have no id and keep their order
						key={i}
					>
						{taskSentence(t)}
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
				<Fact icon={<ClockIcon className="size-3.5" />}>
					{endsLabel ??
						(job.endsAt ? (
							<>
								ends <RelativeTime date={job.endsAt} />
							</>
						) : (
							"not live yet"
						))}
				</Fact>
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
