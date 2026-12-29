// The wallet history sentences of rewards the site pays outside a game event,
// and of contract entry fees (#214, taken in game or on the site),
// spread into LEDGER_REASONS (./ledger.ts). No imports: client components read
// them from there.
export const SITE_REWARD_LEDGER_REASONS = {
	"game:challenges.setCompleted": {
		group: "rewards",
		text: "Campaign completed",
	},
	"game:contracts.entryFee": {
		group: "rewards",
		text: "Contract entry fee",
	},
	"game:contracts.entryFeeReturn": {
		group: "rewards",
		refund: true,
		text: "Contract entry fee returned",
	},
	"guild.levelReward": { group: "rewards", text: "Guild level reward" },
	// The same rewards as in game, paid by a click or a repair on the website.
	"site:challenges.completed": {
		group: "rewards",
		text: "Campaign goal completed",
	},
	"site:challenges.setCompleted": {
		group: "rewards",
		text: "Campaign completed",
	},
	"site:contracts.abandon": { group: "rewards", text: "Contract abandoned" },
	"site:contracts.campaignFeeReturn": {
		group: "rewards",
		text: "Contract drop fee returned",
	},
	"site:contracts.entryFee": {
		group: "rewards",
		text: "Contract entry fee",
	},
	"site:contracts.turnIn": { group: "rewards", text: "Contract turned in" },
	"site:groupquests.completed": {
		group: "rewards",
		text: "Group contract completed",
	},
	"site:levelUp": { group: "rewards", text: "Level up reward" },
	"site:loot:pinata": {
		group: "rewards",
		text: "Piñata pieces nobody picked up",
	},
	"site:partner.xp": { group: "rewards", text: "XP from a partner server" },
	"site:quests.completed": {
		group: "rewards",
		text: "Daily contract completed",
	},
	"site:tournament.reward": { group: "rewards", text: "Tournament reward" },
	"tournament.reward": { group: "rewards", text: "Tournament reward" },
} as const;
