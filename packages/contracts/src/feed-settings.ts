/**
 * The posts the activity feed writes about a player's own moments (issue
 * #755), and the switch of each kind in Settings > Privacy > Activity feed.
 * Every kind has a switch, all on until the player turns them off; kinds that
 * belong together (a trade posted and traded) share one.
 *
 * No imports: client code loads this file (zod-free.test.ts).
 */

/** Post kinds about one player's moment (apps/server/src/services/social/moment-posts.ts). */
export const MOMENT_KINDS = [
	"rebirth",
	"level_up",
	"battlepass_done",
	"achievement",
	"title_won",
	"rare_drop",
	"guild_joined",
	"guild_owner",
	"coinflip_win",
	"jackpot_win",
	"unusual_drop",
	"weapon_kept",
	"season_place",
	"contract_done",
	"pack_done",
	"flair_unlocked",
	"big_purchase",
	"trade_posted",
	"trade_sold",
	"thread_new",
	"loadout_shared",
	"workshop_accepted",
	"vote_accepted",
	"mission_done",
	"playtime",
	"climb_best",
	"community_place",
	"advent_done",
	"santa_opened",
	"card_set_done",
	"item_crafted",
	"reputation",
	"bounty_head",
	"screenshot_shared",
	"collection_done",
	"birthday",
	"anniversary",
	"medal_earned",
] as const;
export type MomentKind = (typeof MOMENT_KINDS)[number];

/** Every kind with a switch: the moments, and the older posts about a player. */
export type FeedKind =
	MomentKind | "guild_founded" | "marriage" | "plus_donation";

const post = <K extends string>(
	key: K,
	label: string,
	description: string
) => ({
	default: true as boolean,
	description,
	key,
	label,
	type: "boolean" as const,
});

export const FEED_SETTINGS = [
	post("feedRebirths", "Rebirths", "Post when you are reborn."),
	post(
		"feedLevels",
		"Level Milestones",
		"Post when you reach level 10, level 25 or any 25 levels after that."
	),
	post(
		"feedBattlepass",
		"Finished Battle Passes",
		"Post when you reach the last level of a battle pass."
	),
	post(
		"feedAchievements",
		"Achievements",
		"Post when you reach a goal that unlocks something, like 1,000 kills."
	),
	post(
		"feedTitles",
		"Titles Won",
		"Post when you win a title of the day or become a region owner."
	),
	post(
		"feedDrops",
		"Rare Finds",
		"Post when you find or unbox an item of Legendary quality or better. A private inventory never posts these."
	),
	post("feedGuildFounded", "Founding a Guild", "Post when you found a guild."),
	post("feedGuildJoins", "Joining a Guild", "Post when you join a guild."),
	post(
		"feedGuildOwner",
		"Taking Over a Guild",
		"Post when a guild is handed over to you."
	),
	post(
		"feedCoinflips",
		"Big Coinflip Wins",
		"Post when you win 1,000 Lucky Coins or more in a coinflip."
	),
	post(
		"feedJackpots",
		"Big Jackpot Wins",
		"Post when you win a jackpot of 1,000 Lucky Coins or more."
	),
	post(
		"feedUnusuals",
		"Unusual Finds",
		"Post when you find or unbox an Unusual item. A private inventory never posts these."
	),
	post(
		"feedWeapons",
		"Kept Weapons",
		"Post when you keep a weapon of a giant robot or a Legend. A private inventory never posts these."
	),
	post(
		"feedSeasons",
		"Season Winners",
		"Post when you finish a season in the top 3."
	),
	post(
		"feedContracts",
		"Class Contracts",
		"Post when you finish a class contract."
	),
	post(
		"feedPacks",
		"Challenge Packs",
		"Post when you finish a whole challenge pack."
	),
	post(
		"feedFlair",
		"Flair Unlocked",
		"Post when you earn flair in a season or from the advent calendar."
	),
	post(
		"feedPurchases",
		"Purchases",
		"Post when you get Titan+ or make a large purchase. A large purchase never shows what you paid."
	),
	post("feedWeddings", "Weddings", "Post when you get married."),
	post(
		"feedTrades",
		"Trade Posts",
		"Post when you put up a trade post and when it is traded. A private inventory never posts these."
	),
	post("feedThreads", "Forum Threads", "Post when you start a forum thread."),
	post(
		"feedLoadouts",
		"Shared Loadouts",
		"Post when you make a TF2 loadout public."
	),
	post(
		"feedWorkshop",
		"Workshop and Votes",
		"Post when your workshop item or your vote is accepted."
	),
	post(
		"feedMissions",
		"Finished Missions",
		"Post when you finish a Mann vs. Machine mission for the first time."
	),
	post(
		"feedPlaytime",
		"Playtime Milestones",
		"Post when you reach 10, 50, 100, 250 or 500 hours, and every 500 hours after that."
	),
	post(
		"feedClimb",
		"Climb Records",
		"Post when you beat your best floor in the Climb, from floor 25."
	),
	post(
		"feedCollection",
		"Collection Sections",
		"Post when you complete a section of your collection book. A private inventory never posts these."
	),
	post(
		"feedCommunity",
		"Community Goal Winners",
		"Post when you finish a community goal in the top 3."
	),
	post(
		"feedAdvent",
		"Finished Advent Calendar",
		"Post when you finish the advent calendar without missing a day."
	),
	post(
		"feedSanta",
		"Secret Santa Gifts",
		"Post when you open your Secret Santa gift. A private inventory never posts these."
	),
	post(
		"feedCrafting",
		"Crafted Items",
		"Post when you make a better version of an item in the lab. A private inventory never posts these."
	),
	post(
		"feedCards",
		"Card Sets",
		"Post when you finish a card set. A private inventory never posts these."
	),
	post(
		"feedBounties",
		"Bounty Heads",
		"Post when you collect the bounty on a player. A private inventory never posts these."
	),
	post(
		"feedReputation",
		"Trade Reputation",
		"Post when you reach 10, 25, 50 or 100 good trade ratings, and every 100 after that."
	),
	post(
		"feedScreenshots",
		"Screenshots",
		"Post when your screenshot is accepted for the site, with your name on it."
	),
	post(
		"feedBirthday",
		"Birthday",
		"Post on your birthday. Your age and birth date are never shown."
	),
	post(
		"feedAnniversaries",
		"Wedding Anniversaries",
		"Post on the day you got married, every year."
	),
	post(
		"feedMedals",
		"Medals",
		"Post when you earn a medal. A private inventory never posts these."
	),
];

export type FeedSettingKey = (typeof FEED_SETTINGS)[number]["key"];

export const FEED_SETTING_KEYS: readonly FeedSettingKey[] = FEED_SETTINGS.map(
	({ key }) => key
);

/** The switch that keeps each kind out of the feed. */
export const FEED_SWITCH: Readonly<Record<FeedKind, FeedSettingKey>> = {
	achievement: "feedAchievements",
	advent_done: "feedAdvent",
	anniversary: "feedAnniversaries",
	battlepass_done: "feedBattlepass",
	big_purchase: "feedPurchases",
	birthday: "feedBirthday",
	bounty_head: "feedBounties",
	card_set_done: "feedCards",
	climb_best: "feedClimb",
	coinflip_win: "feedCoinflips",
	collection_done: "feedCollection",
	community_place: "feedCommunity",
	contract_done: "feedContracts",
	flair_unlocked: "feedFlair",
	guild_founded: "feedGuildFounded",
	guild_joined: "feedGuildJoins",
	guild_owner: "feedGuildOwner",
	item_crafted: "feedCrafting",
	jackpot_win: "feedJackpots",
	level_up: "feedLevels",
	loadout_shared: "feedLoadouts",
	marriage: "feedWeddings",
	medal_earned: "feedMedals",
	mission_done: "feedMissions",
	pack_done: "feedPacks",
	playtime: "feedPlaytime",
	plus_donation: "feedPurchases",
	rare_drop: "feedDrops",
	rebirth: "feedRebirths",
	reputation: "feedReputation",
	santa_opened: "feedSanta",
	screenshot_shared: "feedScreenshots",
	season_place: "feedSeasons",
	thread_new: "feedThreads",
	title_won: "feedTitles",
	trade_posted: "feedTrades",
	trade_sold: "feedTrades",
	unusual_drop: "feedUnusuals",
	vote_accepted: "feedWorkshop",
	weapon_kept: "feedWeapons",
	workshop_accepted: "feedWorkshop",
};
