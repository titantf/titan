// One sponsored quest as the sponsor and staff read it: its state, its
// objective and where its credits are.
import type { SponsoredQuestSummary } from "@hype/contracts/sponsored-quests";
import type { ReactNode } from "react";

import { Credits } from "@/components/core/num";
import { RelativeTime } from "@/components/site/relative-time";
import { countLabel } from "@/lib/format";

export const STATUS_LABEL: Record<SponsoredQuestSummary["status"], string> = {
	cancelled: "Cancelled",
	ended: "Ended",
	live: "Live",
	pending: "Waiting for review",
	rejected: "Rejected",
	taken_down: "Taken down",
};

function Money({ children, label }: { children: ReactNode; label: string }) {
	return (
		<div>
			<dt className="text-muted-foreground text-xs">{label}</dt>
			<dd className="font-medium text-sm tabular-nums">{children}</dd>
		</div>
	);
}

/** When it closes, or closed. */
function Dates({ quest }: { quest: SponsoredQuestSummary }) {
	if (quest.status === "pending") {
		return (
			<>
				Runs {countLabel(quest.durationDays, "day")} from the moment staff
				approve it. Sent <RelativeTime date={quest.createdAt} />.
			</>
		);
	}
	if (quest.status === "live" && quest.endsAt) {
		return (
			<>
				Stops <RelativeTime date={quest.endsAt} />.
			</>
		);
	}
	return quest.closedAt ? (
		<>
			Closed <RelativeTime date={quest.closedAt} />.
		</>
	) : null;
}

export function QuestFacts({ quest }: { quest: SponsoredQuestSummary }) {
	const { review } = quest;
	return (
		<>
			{/* Without a text of its own the objective is already the title. */}
			{quest.objective === quest.description ? null : (
				<p className="text-sm">{quest.objective}</p>
			)}
			<dl className="grid grid-cols-2 gap-3 rounded-lg bg-muted/50 p-3 sm:grid-cols-4">
				<Money label="Paid in">
					<Credits cents={quest.poolCents} />
				</Money>
				<Money label="Paid to players">
					<Credits cents={quest.paidCents} />
				</Money>
				<Money label="Given back">
					<Credits cents={quest.refundedCents} />
				</Money>
				<Money label="Held">
					<Credits cents={quest.escrowCents} />
				</Money>
			</dl>
			<p className="text-muted-foreground text-xs">
				<Credits cents={quest.rewardCents} /> each for up to{" "}
				{countLabel(quest.slots, "player")}. {quest.completions} paid
				{quest.held > 0
					? `, ${countLabel(quest.held, "player")} on it now`
					: ""}
				. <Dates quest={quest} />
				{review ? ` ${review.reviewer}: ${review.reason}` : ""}
			</p>
		</>
	);
}
