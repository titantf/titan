// The numbers of ./mvm-record-rewards. No zod here: pages in the browser read them.
export const MVM_RECORD_REWARDS = {
	/** 5 stars on every mission of a map with at least this many missions. */
	map: { chest: "Legendary", minMissions: 2 },
	/** Each player passed on the board: a share of the mission's normal XP, up to `most`. */
	passed: { most: 0.5, xp: 0.05 },
	/** A new best time of the player. It must be this much faster than the old one. */
	pr: { minFaster: 0.01, xp: 0.25 },
	/** The first time a player gets these stars on a mission. */
	stars: { 2: "Common", 3: "Uncommon", 4: "Rare", 5: "Epic" },
	/** Each wave the player had a new best time in, up to `most` in one run. */
	waves: { most: 0.25, pr: 0.01, wr: 0.05 },
	/**
	 * The best places of each board at the end of a week (Monday 00:00 UTC), by
	 * the ranked runs of that week. A board needs `minPlayers`, and a player is
	 * paid for their best `most` boards. No week before `firstWeek` pays.
	 */
	weekly: {
		firstWeek: "2026-12-28",
		minPlayers: 5,
		most: 5,
		places: [
			{ chest: "Epic", to: 1, xp: 1 },
			{ chest: "Rare", to: 3, xp: 0.5 },
			{ chest: "Uncommon", to: 10, xp: 0.25 },
		],
	},
	/** A new best time of everyone, which beats the time of other players. */
	wr: { chest: "Epic", xp: 1 },
} as const;
