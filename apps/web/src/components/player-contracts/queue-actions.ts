// What staff can do with a player bounty in the queue.
import type { PlayerContractQueueItem } from "@hype/contracts/player-contracts";

export type QueueAction = "approve" | "reject" | "takedown";

type QueueFacts = {
	author: Pick<PlayerContractQueueItem["author"], "steamId">;
	ledger: Pick<PlayerContractQueueItem["ledger"], "escrowCents" | "itemsHeld">;
} & Pick<PlayerContractQueueItem, "status">;

/** Waits for a review that this staff member can't give: it is their own. */
export const needsOtherStaff = (
	{ author, status }: Pick<QueueFacts, "author" | "status">,
	viewerSteamId: string | null
): boolean =>
	status === "pending" &&
	Boolean(viewerSteamId) &&
	author.steamId === viewerSteamId;

export function actionsOf(
	item: QueueFacts,
	viewerSteamId: string | null
): QueueAction[] {
	if (item.status === "pending") {
		return needsOtherStaff(item, viewerSteamId)
			? ["reject"]
			: ["approve", "reject"];
	}
	const unsettled =
		item.status === "ended" &&
		(item.ledger.escrowCents > 0 || item.ledger.itemsHeld > 0);
	return item.status === "live" || unsettled ? ["takedown"] : [];
}
