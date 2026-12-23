"use client";

// Who gives the rewards of an event's campaign (#1496): staff pick from the
// reward catalogue, any other host gives items from their own inventory and
// says for how many players. The server checks and holds those items.
import { ITEM_REWARD_LIMITS as I } from "@hype/contracts/item-reward-limits";
import { Input } from "@hype/ui/components/input";
import { cn } from "@hype/ui/lib/utils";

import {
	type PickedReward,
	RewardItems,
} from "@/components/challenges/factory/reward-items";
import {
	type HeldCopies,
	isHeld,
	itemsProblem,
	playersLabel,
	playersPaid,
	withHeld,
} from "@/components/player-contracts/designer/reward-draft";
import { RewardPicker } from "@/components/player-contracts/designer/reward-picker";
import { useRewardItems } from "@/components/player-contracts/designer/use-reward-items";

import { type CampaignDraft, campaignPicks } from "./event-campaign-draft";
import { FieldBox } from "./event-form-fields";

export interface RewardGiver {
	/** What the campaign holds of the host's own items; null: staff gives. */
	held: readonly HeldCopies[] | null;
	/** The most of one reward item. */
	maxQuantity: number;
}

const NONE_HELD: readonly HeldCopies[] = [];

/** How the viewer gives rewards here (null: not at all, or not loaded). */
export function useRewardGiver(
	draft: CampaignDraft | null,
	maxQuantity: number
): RewardGiver | null {
	const stock = useRewardItems().data ?? null;
	if (maxQuantity > 0) {
		return { held: null, maxQuantity };
	}
	return isHeld(stock)
		? { held: draft?.held ?? NONE_HELD, maxQuantity: I.quantityMax }
		: null;
}

/** The reward items of one contract, or of the campaign. */
export const CampaignRewards = ({
	giver: { held, maxQuantity },
	onChange,
	value,
}: {
	giver: RewardGiver;
	onChange: (value: PickedReward[]) => void;
	value: PickedReward[];
}) =>
	held ? (
		<RewardPicker held={held} onChange={onChange} slots={null} value={value} />
	) : (
		<RewardItems maxQuantity={maxQuantity} onChange={onChange} value={value} />
	);

/** How many players the host's items are for, and how many they can pay. */
export function RewardPlayers({
	draft,
	held,
	onChange,
}: {
	draft: CampaignDraft;
	held: readonly HeldCopies[];
	onChange: (patch: Partial<CampaignDraft>) => void;
}) {
	const stock = withHeld(useRewardItems().data ?? null, held);
	const picks = campaignPicks(draft);
	if (picks.length === 0) {
		return null;
	}
	const problem = itemsProblem(picks, draft.players, stock);
	const paid = playersPaid(picks, stock);
	return (
		<FieldBox
			htmlFor="campaign-players"
			label="Players who can earn the rewards"
			note="The items leave your inventory when you save the event. Each contract pays this many players, first come, first served. What is left comes back one hour after the last date ends, or at once when the event is cancelled."
			wide
		>
			<Input
				className="w-28 tabular-nums"
				id="campaign-players"
				max={I.heldMax}
				min={1}
				onChange={(e) =>
					onChange({
						players: Math.min(
							I.heldMax,
							Math.max(1, Math.floor(Number(e.target.value)) || 1)
						),
					})
				}
				type="number"
				value={draft.players}
			/>
			<p
				className={cn(
					"text-xs",
					problem ? "text-warning" : "text-muted-foreground"
				)}
				role="status"
			>
				{problem
					? `${problem}.`
					: `Your items can pay ${playersLabel(paid ?? 0)}.`}
			</p>
		</FieldBox>
	);
}
