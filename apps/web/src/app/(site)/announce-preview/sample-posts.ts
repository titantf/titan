// SAMPLE system posts for the announcement preview: one per kind, with the
// wording the server writes (services/social/system-posts.ts). Preview only.
import type { FeedPost } from "@/components/social/types";
import { SAMPLE_MOMENTS } from "./sample-moments";
import { items, post } from "./sample-post";

export const SAMPLE_SYSTEM_POSTS: FeedPost[] = [
	post(1, "community_challenge_started", {
		href: "/contracts/community",
		icon: "fist",
		subtitle: "Destroy 1,000 tanks (312/1,000)",
		title: "A new community goal has started.",
	}),
	post(2, "community_challenge_completed", {
		href: "/contracts/community",
		icon: "check",
		subtitle:
			"Destroy 1,000 tanks 1,000/1,000 — Everyone who contributed has been rewarded.",
		title: "The community goal has been reached.",
	}),
	post(3, "daily_raid", {
		href: "/servers",
		icon: "raid",
		subtitle:
			"Play on x1000 servers for a boost in gems and experience points!",
		title: "A new daily raid started",
	}),
	post(4, "blog", {
		banner: "/demo/banners/02.svg",
		href: "/blog/sample",
		icon: "newspaper",
		subtitle: "Patch 4.2: Harvest Moon",
		title: "A blog post was published",
	}),
	post(5, "patch", {
		href: "/updates",
		icon: "list",
		subtitle: "Titan 4.2",
		title: "An update is out",
	}),
	post(
		6,
		"giveaway",
		{
			href: "/casino/giveaways",
			icon: "gift",
			items: items(3),
			subtitle: "New player starter pack",
			title: "Payload Pat is hosting a new giveaway",
		},
		"Payload Pat"
	),
	post(7, "safe_new", {
		href: "/casino/breakthesafe",
		icon: "bomb",
		subtitle: "Crack it open!",
		title: "A new safe has arrived!",
	}),
	post(8, "safe_unlocked", {
		href: "/casino/breakthesafe",
		icon: "unlock",
		subtitle: "Code 0417 · Pot $182.50",
		title: "The 14th safe was unlocked by Ubersaw Uli",
	}),
	post(9, "safe_exploded", {
		href: "/casino/breakthesafe",
		icon: "explode",
		subtitle: "Better luck with the next one.",
		title: "The 15th safe has exploded!",
	}),
	post(10, "lottery_winner", {
		href: "/casino/lottery",
		icon: "ticket",
		items: items(43),
		subtitle: "with ticket number 102!",
		title: "Ubersaw Uli has won $27 from Lottery #1",
	}),
	post(11, "marriage", {
		href: "/leaderboards/couples",
		icon: "heart",
		subtitle: "Congratulations to the new couple!",
		title: "Minicrit accepted Redmond's marriage proposal",
	}),
	post(12, "safe_status", {
		href: "/casino/breakthesafe",
		icon: "key",
		subtitle: "with a total of 1,204 unlock attempts.",
		title: "The 16th safe currently has $96.40",
	}),
	post(13, "lottery_status", {
		href: "/casino/lottery",
		icon: "ticket",
		subtitle: "with a total of 418 tickets.",
		title: "Lottery #2 currently has $64",
	}),
	post(
		14,
		"lottery_contribution",
		{
			href: "/casino/lottery",
			icon: "donate",
			items: items(1),
			subtitle: "worth $4.5 to this week's lottery.",
			title: "Hale Yeah has contributed 1 items",
		},
		"Hale Yeah"
	),
	post(
		15,
		"plus_donation",
		{
			href: "/plus",
			icon: "plus",
			subtitle: "for 1 month of Titan+!",
			title: "Kaboom Kim has donated USD 5.00",
		},
		"Kaboom Kim"
	),
	post(
		16,
		"mystery_box",
		{
			href: "/market",
			icon: "box",
			subtitle: '"Lucky Dip" for $5',
			title: "Redmond has created a bundle",
		},
		"Redmond"
	),
	post(
		17,
		"lfg",
		{
			href: "/servers#parties",
			icon: "users",
			subtitle: "Titanium Tank tonight 8pm UTC Party",
			title: "Minicrit is looking for 6 players to join their party",
		},
		"Minicrit"
	),
	post(
		19,
		"rebirth",
		{
			href: "/rebirth",
			icon: "trophy",
			subtitle: "Now Rebirth 2, earning 2x career XP.",
			title: "Ember was reborn",
		},
		"Ember"
	),
	post(
		20,
		"level_up",
		{
			href: "/leaderboards/career",
			icon: "trophy",
			subtitle: "On the way up again after Rebirth 1.",
			title: "Wrenchley reached level 75",
		},
		"Wrenchley"
	),
	post(
		21,
		"battlepass_done",
		{
			href: "/battlepass",
			icon: "ticket",
			subtitle: "All 50 levels done.",
			title: "Sticky Sue finished the Smissmas battle pass",
		},
		"Sticky Sue"
	),
	post(
		22,
		"achievement",
		{
			href: "/settings/customization",
			icon: "check",
			subtitle: "Unlocks Caution tape.",
			title: "Pocket Medic reached 1,000 kills",
		},
		"Pocket Medic"
	),
	post(
		23,
		"title_won",
		{
			href: "/titles",
			icon: "trophy",
			subtitle: "Gifted 14 players.",
			title: "Noel won the title Gift Giver",
		},
		"Noel"
	),
	post(
		24,
		"rare_drop",
		{
			href: "/drops",
			icon: "box",
			items: items(4, 3),
			subtitle: "",
			title: "Market Gardener unboxed 4 rare items",
		},
		"Market Gardener"
	),
	post(
		25,
		"guild_joined",
		{
			href: "/guilds",
			icon: "users",
			subtitle: "[TANK] Tank Busters",
			title: "Rookie joined a guild",
		},
		"Rookie"
	),
	post(
		26,
		"guild_owner",
		{
			href: "/guilds",
			icon: "users",
			subtitle: "[TANK] Tank Busters",
			title: "Captain Crit now leads a guild",
		},
		"Captain Crit"
	),
	post(
		27,
		"coinflip_win",
		{
			href: "/casino/coinflips",
			icon: "donate",
			subtitle: "Coinflip #4,812.",
			title: "Lucky Lou won 1,800 Lucky Coins in a coinflip",
		},
		"Lucky Lou"
	),
	post(
		28,
		"jackpot_win",
		{
			href: "/casino/jackpot/history",
			icon: "donate",
			subtitle: "Round #1,207. The chance to win was 8.31%.",
			title: "High Roller won the jackpot of 6,400 Lucky Coins",
		},
		"High Roller"
	),
	post(
		29,
		"unusual_drop",
		{
			href: "/drops",
			icon: "box",
			items: items(1),
			subtitle: "Effect: Burning Flames.",
			title: "Hat Hattie unboxed an Unusual Team Captain",
		},
		"Hat Hattie"
	),
	post(
		30,
		"weapon_kept",
		{
			href: "/drops",
			icon: "fist",
			items: items(1),
			subtitle: "Taken from a giant robot.",
			title: "Tank Tina kept Colossal Minigun",
		},
		"Tank Tina"
	),
	post(
		31,
		"season_place",
		{
			href: "/leaderboards/seasons",
			icon: "trophy",
			subtitle: "",
			title: "Ace Annie finished 2nd in Season 4",
		},
		"Ace Annie"
	),
	post(
		32,
		"contract_done",
		{
			href: "/contracts",
			icon: "check",
			subtitle: "Medic Duty.",
			title: "Pocket Pete finished a class contract",
		},
		"Pocket Pete"
	),
	post(
		33,
		"pack_done",
		{
			href: "/contracts/campaign",
			icon: "check",
			subtitle: "Harvest Moon.",
			title: "Busy Bea finished a challenge pack",
		},
		"Busy Bea"
	),
	post(
		34,
		"flair_unlocked",
		{
			href: "/settings/customization",
			icon: "unlock",
			subtitle: "Santa Hat 2026.",
			title: "Jolly Jo unlocked new flair",
		},
		"Jolly Jo"
	),
	post(
		35,
		"big_purchase",
		{
			href: "/shop",
			icon: "donate",
			subtitle: "Thank you for supporting Titan!",
			title: "Generous Gil bought a gift card",
		},
		"Generous Gil"
	),
	post(
		36,
		"trade_posted",
		{
			href: "/market/posts",
			icon: "box",
			subtitle: "Team Captain, Name Tag and 3 more.",
			title: "Swap Sam posted 2 trades",
		},
		"Swap Sam"
	),
	post(
		37,
		"trade_sold",
		{
			href: "/market/posts",
			icon: "box",
			subtitle: "Name Tag.",
			title: "Swap Sam completed a trade",
		},
		"Swap Sam"
	),
	post(
		38,
		"thread_new",
		{
			href: "/forum",
			icon: "newspaper",
			subtitle: "Best Engineer spots on Mannworks.",
			title: "Chatty Cat started a forum thread",
		},
		"Chatty Cat"
	),
	post(
		39,
		"loadout_shared",
		{
			href: "/loadout?loadouts=browse",
			icon: "list",
			subtitle: "Winter Scout.",
			title: "Fancy Fran shared a loadout",
		},
		"Fancy Fran"
	),
	post(
		40,
		"workshop_accepted",
		{
			href: "/workshop",
			icon: "check",
			subtitle: "Clockwork Wrench.",
			title: "Maker Mo got a workshop item accepted",
		},
		"Maker Mo"
	),
	post(
		41,
		"vote_accepted",
		{
			href: "/forum/votes",
			icon: "check",
			subtitle: "More night maps.",
			title: "Idea Ida got a vote accepted",
		},
		"Idea Ida"
	),
	post(42, "guild_renamed", {
		href: "/guilds",
		icon: "users",
		subtitle: "[TANK] Tank Busters",
		title: "A guild has a new name",
	}),
	post(43, "legend_defeated", {
		href: "/return-of-the-legends",
		icon: "trophy",
		subtitle: "Final blow: Ember.",
		title: "Legend I · Jun has fallen",
	}),
	...SAMPLE_MOMENTS,
];

/** A player's own post, to see an announcement next to an ordinary one. */
export const SAMPLE_USER_POST: FeedPost = post(18, "user", null, "sol", {
	html: "<p>anyone up for dodgeball later?</p>",
});
