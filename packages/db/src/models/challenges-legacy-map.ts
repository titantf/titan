// Work package: challenges. Legacy MySQL table map, split from ./challenges.
/* -------------------------------------------------------------------------- */
/* Migration map (legacy MySQL → Mongo).                                       */
/* -------------------------------------------------------------------------- */
export const challengesLegacyTableMap = {
	challenge: {
		collection: "challenges",
		fields: {
			author: "authorId", // steam3 → User (+ authorSteamId); '0' → null
			challenge_date: "publishedAt",
			challenge_description: "description", // unescape "\\n"
			challenge_id: "legacyId",
			challenge_module_map: "map",
			challenge_module_parameters: "parameters",
			challenge_name: "name",
			challenge_points: "points",
			challenge_set: "setId",
			challenge_unlock: "unlockAt", // absolute: challenge_date + challenge_unlock
			law_module: "lawModuleId",
		},
		model: "Challenge",
		refs: {
			author: "User",
			challenge_set: "ChallengeSet",
			law_module: "LawModule",
		},
	},
	challenge_category: {
		collection: "challenge_categories",
		fields: {
			category_banner: "banner",
			category_description: "description", // unescape "\\n"
			category_enabled: "enabled",
			category_id: "legacyId",
			category_name: "name",
		},
		model: "ChallengeCategory",
		refs: {},
	},
	challenge_community: {
		collection: "community_challenges",
		fields: {
			challenge_disabled: "disabled",
			challenge_id: "legacyId",
			challenge_name: "name",
			challenge_points: "points",
			challenge_points_cache: "pointsCache",
		},
		model: "CommunityChallenge",
		refs: {},
	},
	challenge_community_inventory: {
		collection: "community_challenge_weeks",
		fields: {
			challenge_completed: "completedAt", // 0 → null
			challenge_expire: "expiresAt",
			challenge_id: "challengeId",
			challenge_points_cache: "goal",
			challenge_progress: "progress",
			challenge_started: "startedAt",
			challenge_status: "status", // 0 → active, 1 → completed
			id: "legacyId", // also week = id − 1
		},
		model: "CommunityChallengeWeek",
		refs: { challenge_id: "CommunityChallenge" },
	},
	challenge_community_progress: {
		collection: "community_challenge_contributions",
		fields: {
			challenge_uid: "weekId",
			// production column (the game's community.sp adds to it); absent from the inferred schema
			points: "points",
			steamid: "steamId", // Steam3 → SteamID64 (+ userId lookup); de-duplicated per (week, steamid)
		},
		model: "CommunityChallengeContribution",
		refs: { challenge_uid: "CommunityChallengeWeek", steamid: "User" },
	},
	challenge_inventory: {
		collection: "user_challenges",
		fields: {
			challenge_completed: "completedAt", // 0 → null ("Not Recorded")
			challenge_id: "challengeId", // also setId = challenge.challenge_set
			challenge_pinned: "pinned",
			challenge_progress: "progress",
			challenge_received: "receivedAt",
			challenge_status: "status", // 0 active, 1 completed, 2 disabled
			steamid: "steamId", // Steam3 → SteamID64 (+ userId lookup)
		},
		model: "UserChallenge",
		refs: { challenge_id: "Challenge", steamid: "User" },
	},
	challenge_requirement: {
		collection: "challenge_requirements",
		fields: {
			set_id: "setId",
			set_requirement_id: "requiredSetId",
		},
		model: "ChallengeRequirement",
		refs: { set_id: "ChallengeSet", set_requirement_id: "ChallengeSet" },
	},
	challenge_reward: {
		collection: "challenge_rewards",
		fields: {
			challenge_id: "challengeId",
			item_id: "itemId",
			quantity: "quantity",
		},
		model: "ChallengeReward",
		refs: { challenge_id: "Challenge", item_id: "StoreItem" },
	},
	challenge_set: {
		collection: "challenge_sets",
		fields: {
			author: "authorId", // steam3 → User (+ authorSteamId); '0' → null (system)
			set_category: "categoryId",
			set_code: "code",
			set_date: "publishedAt",
			set_description: "description",
			set_enabled: "enabled",
			set_expires: "expiresAt", // absolute: set_expires > 0 ? set_date + set_unlock + set_expires : null
			set_id: "legacyId",
			set_name: "name",
			set_reward_requirements: "rewardRequirement",
			set_unlock: "unlockAt", // absolute: set_date + set_unlock
			set_uses: "uses",
			set_uses_remaining: "usesRemaining",
		},
		model: "ChallengeSet",
		refs: { author: "User", set_category: "ChallengeCategory" },
	},
	challenge_set_reward: {
		collection: "challenge_set_rewards",
		fields: {
			item_id: "itemId",
			quantity: "quantity",
			set_id: "setId",
		},
		model: "ChallengeSetReward",
		refs: { item_id: "StoreItem", set_id: "ChallengeSet" },
	},
	law_module: {
		collection: "law_modules",
		fields: {
			module_code: "code",
			module_description: "description",
			module_id: "legacyId",
			module_special: "special",
		},
		model: "LawModule",
		refs: {},
	},
} as const;
