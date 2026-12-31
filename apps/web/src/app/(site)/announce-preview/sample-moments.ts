// Sample posts of the newest moments (#1739): one per kind. Preview only.
import type {
	FeedPost,
	PostTrade,
	SystemEvent,
	TradeSide,
} from "@/components/social/types";
import { items, post } from "./sample-post";

const TF2_ART = "/art/items/juggernaut-disc.webp";

/** A side of a trade with this many sample items. */
function tiles(count: number): TradeSide {
	const { list = [], more = 0 } = items(count) ?? {};
	return { list: list.map((item) => ({ item, name: item.name })), more };
}

const tradePost = (title: string, trade: PostTrade): SystemEvent => ({
	href: trade.href,
	icon: "box",
	subtitle: "",
	title,
	trades: [trade],
});

export const SAMPLE_MOMENTS: FeedPost[] = [
	post(
		44,
		"mission_done",
		{
			href: "/missions",
			icon: "check",
			subtitle: "",
			title: "Robo Rae finished Disk Deletion for the first time",
		},
		"Robo Rae"
	),
	post(
		45,
		"playtime",
		{
			href: "/leaderboards/playtime",
			icon: "trophy",
			subtitle: "",
			title: "Night Nell has played for 500 hours",
		},
		"Night Nell"
	),
	post(
		46,
		"climb_best",
		{
			href: "/arcade/climb",
			icon: "trophy",
			subtitle: "A new personal best.",
			title: "Hop Hana reached floor 42 of the Climb",
		},
		"Hop Hana"
	),
	post(
		47,
		"collection_done",
		{
			href: "/collection",
			icon: "check",
			items: items(1),
			subtitle: "",
			title: "Tidy Tim completed Consumables in the collection book",
		},
		"Tidy Tim"
	),
	post(
		48,
		"community_place",
		{
			href: "/contracts/community",
			icon: "trophy",
			subtitle: "Week 12.",
			title: "Busy Bea finished #2 in the community goal",
		},
		"Busy Bea"
	),
	post(
		49,
		"advent_done",
		{
			href: "/advent",
			icon: "gift",
			subtitle: "Not a day missed.",
			title: "Snowy Sam finished the 2026 advent calendar",
		},
		"Snowy Sam"
	),
	post(
		50,
		"santa_opened",
		{
			href: "/secret-santa",
			icon: "gift",
			items: items(2),
			subtitle: "",
			title: "Merry May opened a Secret Santa gift",
		},
		"Merry May"
	),
	post(
		51,
		"card_set_done",
		{
			href: "/inventory/cards",
			icon: "check",
			items: items(1),
			subtitle: "Series 1: The Nine.",
			title: "Card Carl finished a card set",
		},
		"Card Carl"
	),
	post(
		63,
		"medal_earned",
		{
			href: "/inventory/medals",
			icon: "trophy",
			items: items(2),
			subtitle: "Season Top 10 and Silver Top 10.",
			title: "Medal Mel earned 2 medals",
		},
		"Medal Mel"
	),
	post(
		52,
		"item_crafted",
		{
			href: "/chemistry",
			icon: "unlock",
			items: items(1),
			subtitle: "",
			title: "Lab Lou crafted an item in the lab",
		},
		"Lab Lou"
	),
	post(
		53,
		"bounty_head",
		{
			href: "/leaderboards/bounties",
			icon: "trophy",
			items: items(1),
			subtitle: "",
			title: "Quick Quinn collected the bounty on Ember",
		},
		"Quick Quinn"
	),
	post(
		54,
		"reputation",
		{
			href: "/market",
			icon: "check",
			subtitle: "Rated by the players they traded with.",
			title: "Fair Fay has 50 good trade ratings",
		},
		"Fair Fay"
	),
	post(
		55,
		"screenshot_shared",
		{
			href: "/weare",
			icon: "newspaper",
			subtitle: "Sunset on Badwater.",
			title: "Snap Sid has a new screenshot on the wall",
		},
		"Snap Sid"
	),
	post(
		56,
		"birthday",
		{
			href: "/feed",
			icon: "gift",
			subtitle: "Happy birthday!",
			title: "Party Pat is celebrating a birthday",
		},
		"Party Pat"
	),
	post(
		57,
		"anniversary",
		{
			href: "/leaderboards/couples",
			icon: "heart",
			subtitle: "Happy anniversary!",
			title: "Ana and Bo have been married for 3 years",
		},
		"Ana"
	),
	post(58, "guild_contract", {
		href: "/guilds",
		icon: "trophy",
		subtitle: "2 gold medals and 1 silver medal this week.",
		title: "Tank Busters finished its guild contracts",
	}),
	post(
		59,
		"trade_posted",
		tradePost("Trader Tess posted a trade", {
			closed: false,
			has: tiles(7),
			href: "/market/posts",
			id: "sample-titan",
			wants: {
				list: [{ name: "20 gems" }, { name: "Open to offers" }],
				more: 0,
			},
		}),
		"Trader Tess"
	),
	post(
		60,
		"trade_posted",
		tradePost("Outpost Otto posted a trade", {
			closed: false,
			has: {
				list: [
					{
						count: 2,
						image: TF2_ART,
						look: { notes: ["Quality: Strange", "Uncraftable"] },
						name: "Strange Medal",
						tone: "#cf6a32",
					},
				],
				more: 0,
			},
			href: "/outpost",
			id: "sample-tf2",
			wants: {
				list: [
					{
						image: TF2_ART,
						look: { effect: "Hot", notes: ["Quality: Unusual"] },
						name: "Hot Medal",
						tone: "#8650ac",
					},
				],
				more: 0,
			},
		}),
		"Outpost Otto"
	),
	post(
		61,
		"trade_posted",
		tradePost("Trader Tess posted a trade", {
			closed: true,
			has: tiles(2),
			href: "/market/posts",
			id: "sample-closed",
			wants: { list: [{ name: "1,500 credits" }], more: 0 },
		}),
		"Trader Tess"
	),
];
