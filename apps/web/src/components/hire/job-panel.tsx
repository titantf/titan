"use client";

import type { HireJobView } from "@hype/contracts/hire";
import { HIRE_WAIT_TEXT, hireSplit } from "@hype/contracts/hire-rules";
import { Progress } from "@hype/ui/components/progress";

import { ConfirmButton } from "@/components/core/confirm-button";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { useServerNow } from "@/hooks/use-server-now";
import { countLabel, formatClock } from "@/lib/format";

import { EndSummary } from "./deal-summary";
import { minutesLeft, otherOf, sideOf } from "./hire-model";
import { HirePerson } from "./hire-person";
import { useEndJob } from "./use-hire";

/** Why the clock stands still, and until when. */
function StoppedClock({ job }: { job: HireJobView }) {
	const now = useServerNow();
	const left = job.waitUntil
		? Math.max(0, Date.parse(job.waitUntil) - now)
		: null;
	return (
		<div className="rounded-xl bg-muted/50 p-3 text-sm">
			<p className="font-medium">The clock stands still</p>
			<p className="text-muted-foreground">
				{job.waitWhy ? HIRE_WAIT_TEXT[job.waitWhy] : null}{" "}
				{left === null ? null : (
					<span className="tabular-nums" suppressHydrationWarning>
						The job ends in {formatClock(left)} if it does not go on.
					</span>
				)}
			</p>
		</div>
	);
}

/** The job I am in: time left, earned so far, end it early. */
export function JobPanel({
	job,
	steamId,
}: {
	job: HireJobView;
	steamId: string;
}) {
	const end = useEndJob(job.id, "The job is over. The gems are shared.");
	const split = hireSplit(job);
	const iPay = sideOf(job, steamId) === "hirer";
	return (
		<section
			aria-label="My job"
			className="space-y-4 rounded-2xl bg-card p-4 sm:p-5"
		>
			<div className="flex flex-wrap items-center justify-between gap-3">
				<HirePerson
					player={otherOf(job, steamId)}
					sub={iPay ? "Stands as your target" : "Hired you as a target"}
				/>
				<ConfirmButton
					body={<EndSummary split={split} />}
					busy={end.isPending}
					confirmLabel="End job"
					description="Every full minute worked is paid. The rest goes back to the hirer without a fee."
					destructive
					onConfirm={() => end.mutate(undefined)}
					title="End the job now?"
				>
					End early
				</ConfirmButton>
			</div>
			<div className="space-y-2">
				<div className="flex flex-wrap items-center justify-between gap-2 text-sm">
					<span className="font-medium">
						{countLabel(minutesLeft(job), "minute")} left of {job.minutes}
					</span>
					<span className="inline-flex items-center gap-1 text-muted-foreground">
						{iPay ? "Target earned so far" : "You earned so far"}
						<CurrencyAmount amount={split.paidGems} currency="gems" />
					</span>
				</div>
				<Progress
					aria-label="Time worked"
					value={Math.min(100, (job.workedSeconds / (job.minutes * 60)) * 100)}
				/>
			</div>
			{job.status === "waiting" ? <StoppedClock job={job} /> : null}
		</section>
	);
}
