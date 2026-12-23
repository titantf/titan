/**
 * An event's own contract campaign (#1495): the `campaign` part of the event
 * form, and what the form gets back to edit it. The campaign is one challenge
 * pack that belongs to the event: it counts on the event's server only, a
 * player gets it by joining that server, and it runs from the start to the
 * end of the event.
 */
import { z } from "zod";

import type { RewardView } from "./challenges";
import { EVENT_CAMPAIGN_LIMITS as L } from "./event-campaign-limits";
import { ITEM_REWARD_LIMITS } from "./item-reward-limits";
import { itemRewardViewSchema } from "./item-rewards";
import {
	type PlayerContractTaskInput,
	playerContractTaskInputSchema,
} from "./player-contracts";

export { EVENT_CAMPAIGN_LIMITS } from "./event-campaign-limits";

const rewardsSchema = z
	.array(
		z.object({
			itemId: z.string().regex(/^[a-f\d]{24}$/i, "Invalid id"),
			quantity: z.number().int().min(1).max(L.rewardQuantityMax),
		})
	)
	.max(L.rewardsMax)
	.refine(
		(rewards) =>
			new Set(rewards.map((r) => r.itemId.toLowerCase())).size ===
			rewards.length,
		"The same reward is there twice"
	)
	.default([]);

/** The contracts of a campaign and what finishing it pays. */
export const eventCampaignPlanSchema = z
	.object({
		contracts: z
			.array(
				z.object({
					/** "": the words of the task ("Kills as Soldier"). */
					name: z.string().trim().max(L.nameMax).default(""),
					rewards: rewardsSchema,
					task: playerContractTaskInputSchema,
				})
			)
			.min(1, "Add at least one contract")
			.max(L.contractsMax),
		finish: z
			.object({
				/** Contracts to finish for the campaign reward. 0: all of them. */
				count: z.number().int().min(0).max(L.contractsMax).default(0),
				rewards: rewardsSchema,
			})
			.default({ count: 0, rewards: [] }),
		/**
		 * How many players can earn the rewards when the host gives their own
		 * items: that many of each are held (#1496). Not used for staff.
		 */
		players: z.number().int().min(0).max(ITEM_REWARD_LIMITS.heldMax).default(0),
	})
	.refine((plan) => plan.finish.count <= plan.contracts.length, {
		message: "The campaign has fewer contracts than that",
		path: ["finish", "count"],
	});
export type EventCampaignPlan = z.infer<typeof eventCampaignPlanSchema>;

export const eventCampaignInputSchema = z.object({
	description: z.string().trim().max(L.descriptionMax).default(""),
	/** https picture. "": the picture of the event. */
	image: z
		.string()
		.trim()
		.max(500)
		.refine(
			(value) => value === "" || value.startsWith("https://"),
			"Must be an https:// address"
		)
		.default(""),
	name: z.string().trim().min(1, "Give the campaign a name").max(L.nameMax),
	/** Left out: an edit keeps the contracts and rewards as they are. */
	plan: eventCampaignPlanSchema.optional(),
});
export type EventCampaignInput = z.infer<typeof eventCampaignInputSchema>;

/** One contract of a campaign, as the form loads it. */
export interface EventCampaignContract {
	id: string;
	name: string;
	rewards: RewardView[];
	/** null: made another way, so the designer cannot show it. */
	task: PlayerContractTaskInput | null;
}

/** The campaign of an event, as the form loads it. */
export interface EventCampaignForEdit {
	contracts: EventCampaignContract[];
	description: string;
	finish: { count: number; rewards: RewardView[] };
	/** The viewer's own items that are held for this campaign now. */
	held: { copies: number; itemId: string }[];
	image: string;
	name: string;
	/** How many players the held items pay. 0: staff rewards, or none. */
	players: number;
	/** Someone else gives the rewards: the viewer cannot change the contracts. */
	rewardsLocked: boolean;
	/**
	 * A player has it already: the contracts and rewards are fixed, the name,
	 * description and picture are not.
	 */
	started: boolean;
}

/** `EventCampaignForEdit` as an answer, for the API description. */
export const eventCampaignForEditSchema: z.ZodType<EventCampaignForEdit> =
	z.object({
		contracts: z.array(
			z.object({
				id: z.string(),
				name: z.string(),
				rewards: z.array(itemRewardViewSchema),
				task: playerContractTaskInputSchema.nullable(),
			})
		),
		description: z.string(),
		finish: z.object({
			count: z.number(),
			rewards: z.array(itemRewardViewSchema),
		}),
		held: z.array(z.object({ copies: z.number(), itemId: z.string() })),
		image: z.string(),
		name: z.string(),
		players: z.number(),
		rewardsLocked: z.boolean(),
		started: z.boolean(),
	});
