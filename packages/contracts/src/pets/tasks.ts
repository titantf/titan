// What players do with pets that contracts and campaigns can ask for (#2592):
// Titan Law module codes that the server counts by itself, in the transaction
// of the minute, the meal or the hatch (apps/server
// services/challenges/pet-tasks.ts). No game server sends them.
export const PET_TASK_CODES = ["pet_play", "pet_feed", "pet_hatch"] as const;
export type PetTaskCode = (typeof PET_TASK_CODES)[number];

export interface PetTaskRule {
	/** What a UTC day may add at most. */
	dailyMax: number;
	/** The law_modules description. */
	description: string;
	/** Never the best of one time: pets always add up. */
	reach: false;
}

export const PET_TASK_RULES: Readonly<Record<PetTaskCode, PetTaskRule>> = {
	pet_feed: {
		dailyMax: 10,
		description: "A pet fed, on the website or in the game.",
		reach: false,
	},
	pet_hatch: {
		dailyMax: 10,
		description: "A pet egg hatched, bred eggs too.",
		reach: false,
	},
	pet_play: {
		dailyMax: 600,
		description:
			"A full minute on a team in the game with a pet, while not AFK. Counts in every mode.",
		reach: false,
	},
};
