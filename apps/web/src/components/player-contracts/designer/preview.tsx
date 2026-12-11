// Live preview of a draft: the job card exactly as the board shows it, and
// under it the Active Contract text as the in-game ConTracker prints it.
import type { PlayerContractTask } from "@hype/contracts/player-contracts";

import { contrackerText } from "../format";
import { JobCard } from "../job-card";

export interface PreviewJob {
	author: { avatar: string; name: string; steamId: string };
	description: string;
	durationDays: number;
	name: string;
	rewardCents: number;
	runLimitHours: number;
	slots: number;
	tasks: Omit<PlayerContractTask, "label" | "name">[];
}

export function Preview({ job }: { job: PreviewJob }) {
	const tasks = job.tasks.map((t) => ({ ...t, label: "", name: "" }));
	return (
		<div className="space-y-3">
			<p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
				On the board
			</p>
			<JobCard
				endsLabel={`ends ${job.durationDays} day${job.durationDays === 1 ? "" : "s"} after it goes live`}
				job={{
					...job,
					endsAt: null,
					slotsLeft: job.slots,
					status: "live",
					tasks,
				}}
			/>
			<p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
				In game (ConTracker)
			</p>
			<div className="rounded-xl bg-zinc-900 p-4 text-sm text-zinc-100 shadow-inner">
				<p className="mb-2 text-xs text-zinc-400">
					ConTracker, Active Contract
				</p>
				<p className="leading-relaxed whitespace-pre-wrap">
					{contrackerText({
						author: job.author.name,
						description: job.description,
						name: job.name,
						rewardCents: job.rewardCents,
						runLimitHours: job.runLimitHours,
						tasks: job.tasks,
					})}
				</p>
			</div>
		</div>
	);
}
