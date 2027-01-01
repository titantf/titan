// The settings page alone shows these texts, so they stay out of the code every
// page loads for its counters (whats-new.ts).
import type { NewsSection } from "./whats-new";

/** What a section is called where a player turns its counter on or off. */
export const NEWS_LABEL: Record<
	NewsSection,
	{ description: string; title: string }
> = {
	advent: {
		description: "Today's door, once you can open it.",
		title: "Advent calendar",
	},
	answers: {
		description: "Trade offers of yours that were accepted or declined.",
		title: "Answers to your offers",
	},
	arcade: {
		description:
			"New games and lottery rounds, your farm and the daily bonus in Fort Fortune.",
		title: "Arcade",
	},
	battlepass: {
		description: "A new pass.",
		title: "Battle Passes",
	},
	bought: {
		description: "Items your buy orders bought.",
		title: "Filled buy orders",
	},
	campaign: {
		description: "New campaigns and contract packs.",
		title: "Campaigns",
	},
	"contract-market": {
		description:
			"New contracts on the Contract market, and rewards you can claim.",
		title: "Contract market",
	},
	dailies: {
		description: "The daily reward and weekly playtime rewards.",
		title: "Daily rewards",
	},
	daily: {
		description: "New daily and side contracts.",
		title: "Daily contracts",
	},
	events: {
		description: "New events in the next week.",
		title: "Events",
	},
	giveaways: {
		description: "New giveaways of other players.",
		title: "Giveaways",
	},
	"guild-contracts": {
		description: "Contracts your guild picked for this week.",
		title: "Guild contracts",
	},
	"guild-posts": {
		description: "New posts of other members on your guild's page.",
		title: "Guild posts",
	},
	guilds: {
		description:
			"Guild invites, requests to join your guild and last week's results.",
		title: "Guilds",
	},
	lottery: {
		description: "Results of lotteries you had tickets in.",
		title: "Lottery results",
	},
	messages: {
		description: "Conversations with messages you have not read.",
		title: "Private messages",
	},
	offers: {
		description: "Offers other players sent you, until you answer them.",
		title: "Trade offers",
	},
	orders: {
		description: "Buy orders that ran out, with their credits back.",
		title: "Ended buy orders",
	},
	outpost: {
		description: "New comments on your trades, and trade posts about to end.",
		title: "The Outpost",
	},
	santa: {
		description: "Your gift, once you can open it.",
		title: "Secret Santa",
	},
	shop: {
		description: "Items added to the shop.",
		title: "Shop",
	},
	sold: {
		description: "Listings of yours that sold.",
		title: "Sales",
	},
	supply: {
		description: "Offers that opened or were restocked.",
		title: "Supply Store",
	},
	tickets: {
		description: "Enough reward tickets for Titan+ time.",
		title: "Titan+",
	},
	updates: {
		description: "New patch notes and announcements.",
		title: "Updates",
	},
	votes: {
		description: "New community votes you can answer.",
		title: "Votes",
	},
	"weapon-votes": {
		description: "New weapon and subtitle changes you can vote on.",
		title: "Weapon votes",
	},
	withdrawals: {
		description: "TF2 items you withdrew, until you accept them on Steam.",
		title: "Item withdrawals",
	},
	workshop: {
		description: "Answers from staff and new comments on what you sent in.",
		title: "Your Workshop submissions",
	},
};
