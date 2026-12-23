/**
 * The posts the activity feed writes about a player's own moments (issue
 * #755), and the switch of each kind in Settings > Privacy > Activity feed.
 * One kind, one switch, all on until the player turns them off.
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
] as const;
export type MomentKind = (typeof MOMENT_KINDS)[number];

/** Every kind with a switch: the moments, and the older post about a new guild. */
export type FeedKind = MomentKind | "guild_founded";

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
		"Post when you win a coinflip worth $50 or more."
	),
	post(
		"feedJackpots",
		"Big Jackpot Wins",
		"Post when you win a jackpot worth $50 or more."
	),
];

export type FeedSettingKey = (typeof FEED_SETTINGS)[number]["key"];

export const FEED_SETTING_KEYS: readonly FeedSettingKey[] = FEED_SETTINGS.map(
	({ key }) => key
);

/** The switch that keeps each kind out of the feed. */
export const FEED_SWITCH: Readonly<Record<FeedKind, FeedSettingKey>> = {
	achievement: "feedAchievements",
	battlepass_done: "feedBattlepass",
	coinflip_win: "feedCoinflips",
	guild_founded: "feedGuildFounded",
	guild_joined: "feedGuildJoins",
	guild_owner: "feedGuildOwner",
	jackpot_win: "feedJackpots",
	level_up: "feedLevels",
	rare_drop: "feedDrops",
	rebirth: "feedRebirths",
	title_won: "feedTitles",
};
