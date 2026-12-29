// A card of the contracts hub as an item of the tracked list (./tracking.ts).
import type { ContractKind, HubContract } from "@hype/contracts/contracts-hub";
import { hubTitle } from "@hype/contracts/contracts-hub-filter";
import type {
	TrackedItem,
	TrackedItemRef,
} from "@hype/contracts/player-tracking";

/** The tab of the Contracts page that lists each kind. */
const TAB: Record<ContractKind, string> = {
	challenge: "/contracts/campaign",
	class: "/contracts/elite",
	job: "/contracts/market",
	quest: "/contracts/daily",
	side: "/contracts/side",
};

/** Progress and goal of a hub card: score, or the tasks added up. */
function cardProgress(card: HubContract): { goal: number; progress: number } {
	if (card.mode === "score") {
		return { goal: card.scoreGoal, progress: card.score };
	}
	return card.tasks.reduce(
		(sum, t) => ({
			goal: sum.goal + t.goal,
			progress: sum.progress + Math.min(t.progress, t.goal),
		}),
		{ goal: 0, progress: 0 }
	);
}

/** Its tab, searched for its title. Guild contracts are on the Guild tab only. */
const hrefOf = (card: HubContract, title: string): string =>
	card.guildContractId === undefined
		? `${TAB[card.kind]}?q=${encodeURIComponent(title)}`
		: "/contracts/guild";

/** The Team Contract of a server: it has no card, only its own tab. */
export const trackedTeam = (ref: TrackedItemRef): TrackedItem => ({
	...ref,
	expiresAt: null,
	goal: 0,
	href: "/contracts/team",
	name: "Team Contract",
	progress: 0,
	rewards: [],
});

/** The card as a tracked item. A daily contract is named by its objective. */
export function trackedCard(
	ref: TrackedItemRef,
	card: HubContract
): TrackedItem {
	const name = hubTitle(card);
	return {
		...ref,
		...cardProgress(card),
		expiresAt: card.deadline ? Date.parse(card.deadline) : null,
		href: hrefOf(card, name),
		name,
		rewards: card.rewards,
	};
}
