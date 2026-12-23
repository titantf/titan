// Facts for the Handler from pages that render on the server only: they have
// no query he could watch, so the page leaves him what it shows (HandlerFact).

import type { CommunityOverview } from "@hype/contracts/challenges";
import { plainText } from "@hype/contracts/colour-codes";
import type {
	PlayerContractBoard,
	PlayerContractMine,
} from "@hype/contracts/player-contracts";

import { countLabel, formatCredits } from "@/lib/format";

export interface CommunityFact {
	/** Null when no week runs. */
	current: {
		done: boolean;
		endsAt: string;
		goal: number;
		name: string;
		progress: number;
		week: number;
	} | null;
	/** What the viewer added this week; 0 for a visitor. */
	points: number;
}

export interface WorkshopFact {
	/** The first contract on the board that has a name and a reward. */
	job: { id: string; name: string; reward: string } | null;
	/** Every live contract; null when filters hide a part of them. */
	total: number | null;
}

export interface MineFact {
	live: number;
}

export interface HandlerFacts {
	community: CommunityFact;
	mine: MineFact;
	workshop: WorkshopFact;
}

export const handlerFactKey = (topic: keyof HandlerFacts) =>
	["merchants", "handler", topic] as const;

export function communityFact(data: CommunityOverview): CommunityFact {
	const { current } = data;
	return {
		current: current
			? {
					done:
						current.status === "completed" || current.progress >= current.goal,
					endsAt: current.expiresAt,
					goal: current.goal,
					name: plainText(current.challengeName),
					progress: current.progress,
					week: current.week,
				}
			: null,
		points: data.you?.points ?? 0,
	};
}

type BoardJob = PlayerContractBoard["items"][number];

/** "$5.00 credits and 2 items"; "" when it pays neither. */
function jobReward(job: BoardJob): string {
	const parts: string[] = [];
	if (job.rewardCents > 0) {
		parts.push(formatCredits(job.rewardCents, { unit: true }));
	}
	if (job.itemRewards.length > 0) {
		parts.push(countLabel(job.itemRewards.length, "item"));
	}
	return parts.join(" and ");
}

export function workshopFact(
	board: PlayerContractBoard,
	filtered: boolean
): WorkshopFact {
	const job = board.items
		.map((item) => ({
			id: item.id,
			name: plainText(item.name),
			reward: jobReward(item),
		}))
		.find((item) => item.name !== "" && item.reward !== "");
	return { job: job ?? null, total: filtered ? null : board.total };
}

export const mineFact = (mine: PlayerContractMine): MineFact => ({
	live: mine.items.filter((item) => item.status === "live").length,
});
