import { WIN_RUN_LADDER } from "@hype/contracts/win-run";
import { prizeText } from "@hype/contracts/win-run-text";
import { cn } from "@hype/ui/lib/utils";

import { SIDE_TITLE } from "@/components/site/section-title";
import { countLabel } from "@/lib/format";

const ROWS = WIN_RUN_LADDER.map((prize, index) => ({
	gives: prizeText(prize),
	wins: index + 1,
}));

/** What each number of wins pays, with the player's own row marked. */
export function RunRewards({ wins }: { wins: number }) {
	return (
		<section
			aria-labelledby="run-rewards-heading"
			className="space-y-3 rounded-xl bg-card p-5 sm:p-6"
		>
			<h2 className={SIDE_TITLE} id="run-rewards-heading">
				Rewards
			</h2>
			<p className="text-muted-foreground text-sm">
				You get one of these when the run ends, not all of them together.
			</p>
			<ol className="-mx-2.5 text-sm">
				{ROWS.map((row) => (
					<li
						aria-current={row.wins === wins ? "step" : undefined}
						className={cn(
							"flex justify-between gap-4 rounded-md px-2.5 py-2",
							row.wins === wins && "bg-tint font-medium"
						)}
						key={row.wins}
					>
						<span
							className={cn(
								"shrink-0 tabular-nums",
								row.wins !== wins && "text-muted-foreground"
							)}
						>
							{countLabel(row.wins, "win")}
						</span>
						<span className="text-right tabular-nums">{row.gives}</span>
					</li>
				))}
			</ol>
		</section>
	);
}
