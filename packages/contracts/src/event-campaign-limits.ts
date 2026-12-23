/** Limits of an event's own contract campaign (#1495). Zod free: the form reads them. */
export const EVENT_CAMPAIGN_LIMITS = {
	contractsMax: 20,
	descriptionMax: 500,
	nameMax: 64,
	rewardQuantityMax: 1_000_000,
	/** Different items on one contract, or on the campaign bonus. */
	rewardsMax: 5,
} as const;
