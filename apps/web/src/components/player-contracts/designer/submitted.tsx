// After paying: waiting for review (new authors) or live at once (trusted).
import { PLAYER_CONTRACT_LIMITS } from "@hype/contracts/player-contract-rules";
import type { PlayerContractCreateResult } from "@hype/contracts/player-contracts";
import { buttonVariants } from "@hype/ui/components/button";
import { CircleCheckIcon, HourglassIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { Credits } from "@/components/core/num";

import { JobCard } from "../job-card";

export function Submitted({ result }: { result: PlayerContractCreateResult }) {
	const live = result.contract.status === "live";
	return (
		<div className="mx-auto max-w-xl space-y-4">
			<div className="space-y-2 rounded-xl bg-card p-5 text-center">
				{live ? (
					<CircleCheckIcon className="mx-auto size-8 text-success" />
				) : (
					<HourglassIcon className="mx-auto size-8 text-muted-foreground" />
				)}
				<h2 className="font-semibold text-lg">
					{live ? "Your job is live" : "Waiting for review"}
				</h2>
				<p className="text-muted-foreground text-sm">
					{live
						? "Players can take it in game from the ConTracker now."
						: `Staff review new authors' jobs. If nobody reviews it within ${PLAYER_CONTRACT_LIMITS.reviewTimeoutHours} hours you get everything back, the listing fee included.`}
				</p>
				<p className="text-muted-foreground text-sm">
					Your balance is now <Credits cents={result.balanceCents} />.
				</p>
			</div>
			<JobCard job={result.contract} />
			<div className="flex flex-wrap justify-center gap-2">
				<Link
					className={buttonVariants()}
					href={`/workshop/contracts/${result.contract.id}` as Route}
				>
					Open the job
				</Link>
				<Link
					className={buttonVariants({ variant: "secondary" })}
					href={"/workshop/contracts/mine" as Route}
				>
					My jobs
				</Link>
			</div>
		</div>
	);
}
