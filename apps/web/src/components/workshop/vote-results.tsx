import { cn } from "@hype/ui/lib/utils";
import { TicketIcon } from "lucide-react";
import { Num } from "@/components/core/num";
import { RelativeTime } from "@/components/site/relative-time";
import { formatCredits } from "@/lib/format";

import type { VoteDetail } from "./types";
import { PlaceTrophy, placeBar, podiumPlaces } from "./vote-podium";

/**
 * The vote's results as bars (gold, silver and bronze trophies for the top
 * three by normal votes) and, for a voter, what they voted for and earned.
 * Hidden until the player has voted.
 */
export function Results({ detail }: { detail: VoteDetail }) {
	const { me, results } = detail;
	if (!results) {
		return (
			<p className="rounded-lg bg-tint p-4 text-center text-muted-foreground text-sm">
				You must vote to see the results.
			</p>
		);
	}
	const places = podiumPlaces(
		results.map((r) => ({ id: r.optionId, value: r.count }))
	);
	return (
		<section className="space-y-3">
			<h2 className="font-medium text-sm">Results</h2>
			{me?.responded ? (
				<p className="text-muted-foreground text-xs">
					You voted for {me.votedFor.join(", ")}{" "}
					{me.votedAt ? <RelativeTime date={me.votedAt} /> : null}
					{me.reward > 0 ? ` and earned ${formatCredits(me.reward)}` : ""}.
					{me.ticketsUsed > 0
						? ` You used ${me.ticketsUsed} ticket${me.ticketsUsed === 1 ? "" : "s"}.`
						: ""}
				</p>
			) : null}
			<ul className="space-y-2">
				{results.map((r) => {
					const place = places.get(r.optionId);
					return (
						<li className="space-y-1" key={r.optionId}>
							<div className="flex items-center justify-between gap-2 text-sm">
								<span
									className={cn(
										"flex min-w-0 items-center gap-1.5",
										place === 1 && "font-semibold text-base"
									)}
								>
									<PlaceTrophy className="size-4" place={place} />
									<span className="truncate">{r.text}</span>
								</span>
								<span className="shrink-0 font-mono text-muted-foreground text-xs tabular-nums">
									<Num value={r.count} /> · {r.percentage}%
									{r.ticketCount > 0 ? (
										<span className="ml-2 inline-flex items-center gap-0.5">
											<TicketIcon className="size-3" />
											<Num value={r.ticketCount} />
										</span>
									) : null}
								</span>
							</div>
							<div className="h-1.5 overflow-hidden rounded-full bg-muted">
								<div
									className={cn(
										"h-full rounded-full",
										placeBar(place, "bg-foreground/50")
									)}
									style={{ width: `${r.percentage}%` }}
								/>
							</div>
						</li>
					);
				})}
			</ul>
		</section>
	);
}
