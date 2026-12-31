// Titan Plus perk catalogue (marketing copy from plus.php). It lists only
// what the servers and the website provide today: game perks name the command
// that uses them, website perks apply on their own. The list is pinned against
// the plugins and economy/titan-plus.mdx by scripts/game/docs-gen.test.ts.

import { PLUS_HEART } from "@hype/contracts/role-marks";
import {
	SERVER_BOOST_LEVELS,
	SERVER_BOOST_WAIT_DAYS,
	SERVER_BOOST_XP_HOURS,
} from "@hype/contracts/server-boosts-rules";

export type PerkRarity = "rare" | "epic" | "legendary" | "mythic";

export interface Perk {
	/** Card picture in public/art (TF2 item icons in art/tf2, see CREDITS.md). */
	art: string;
	/** In-game command(s) that use the perk; absent = applied automatically. */
	command?: string;
	description: string;
	rarity: PerkRarity;
	title: string;
}

export const GAME_PERKS: Perk[] = [
	{
		art: "/art/tf2/name-tag.webp",
		description: `Show off your Plus status with the exclusive pink ${PLUS_HEART} displayed in front of your name in chat.`,
		rarity: "rare",
		title: "Exclusive tag",
	},
	{
		art: "/art/tf2/mann-co-cap.webp",
		command: "!hudstatus",
		description:
			"Pick what other players read after your level when they look at you: your title, Titan+ or Player.",
		rarity: "rare",
		title: "Exclusive HUD status",
	},
	{
		art: "/art/tf2/golden-frying-pan.webp",
		command: "/fakeitem",
		description:
			"Trick everyone into thinking you found or traded something super rare. I found a Golden Pan!",
		rarity: "rare",
		title: "Fake item messages",
	},
	{
		art: "/art/currency/gems.webp",
		description:
			"Earn twice the amount of gems, and you can earn back what you paid for Plus.",
		rarity: "epic",
		title: "2× gems multiplier",
	},
	{
		art: "/art/tf2/description-tag.webp",
		command: "!tag, !tcolor, !pcolor, !chatrainbow",
		description:
			"Create your very own chat tag that will appear beside your name in chat, and it's up to you to decide its colour and the colour of your chat prefix. Set another one for RED and for BLU if you like. Switch on rainbow colours for your tag, name or messages.",
		rarity: "epic",
		title: "Custom tag",
	},
	{
		art: "/art/drawn/join-message.webp",
		description:
			"Write the message everyone reads in chat when you join a server.",
		rarity: "epic",
		title: "Join message",
	},
	{
		art: "/art/tf2/wrench.webp",
		command: "!farmshop, !farmspot",
		description:
			"Level strange weapons faster on the Idle server: up to 10 times the rate of fire, infinite ammo, god mode, crits, speed and a teleport to the targets. Free while your Titan+ is active.",
		rarity: "epic",
		title: "Farm perks",
	},
	{
		art: "/art/tf2/paint-team-spirit.webp",
		command: "!hudcolor",
		description:
			"Change the colour of your info HUD shown to other players when they look at you.",
		rarity: "epic",
		title: "Target HUD",
	},
	{
		art: "/art/tf2/spell-footprints.webp",
		command: "!ctrail, !ctc",
		description:
			"Make your very own unique trail where you decide what colour it should be.",
		rarity: "epic",
		title: "Trails+",
	},
	{
		art: "/art/items-256/contract-booster.webp",
		command: "!contracts",
		description:
			"Hold 5 contracts at a time, instead of 3. If your Titan+ ends, you keep the ones you have.",
		rarity: "epic",
		title: "5 contracts at a time",
	},
	{
		art: "/art/items-256/contract-booster.webp",
		command: "!quests",
		description:
			"Hold up to 8 Daily contracts at once, instead of 5. If your Titan+ ends, you keep the ones you have.",
		rarity: "epic",
		title: "8 Daily contracts",
	},
	{
		art: "/art/items-256/contract-booster.webp",
		command: "!quests",
		description:
			"Up to 3 of your Daily contracts are ones only members get. They ask the same as a normal one and pay 1.5 times the reward. If your Titan+ ends, unfinished ones pause.",
		rarity: "epic",
		title: "Titan+ Daily contracts",
	},
	{
		art: "/art/items-256/giftapult.webp",
		command: "!propgun",
		description:
			"Right click with your melee weapon to launch a random prop: beach balls, pumpkins, rubber ducks, traffic cones and more. Type the command to turn it off or on.",
		rarity: "legendary",
		title: "Trail gun",
	},
	{
		art: "/art/tf2/tour-of-duty-ticket.webp",
		description:
			"The last free slots of every server are kept for Titan+ members and staff, so you can often join when it is full for everyone else. Members and staff who are already playing there fill these slots first.",
		rarity: "legendary",
		title: "Reserved slots",
	},
	{
		art: "/art/tf2/skins/resupply-locker.webp",
		description: `Boost two servers, or one twice. Everyone on a server you boost earns at least ${SERVER_BOOST_LEVELS[0].xpPct}% more XP for ${SERVER_BOOST_XP_HOURS} hours. Boosts of all members add up: they raise the server's level, up to Level ${SERVER_BOOST_LEVELS.length}, for more XP and perks. You can place each boost again after ${SERVER_BOOST_WAIT_DAYS} days. If your Titan+ ends, they sleep until you have it again.`,
		rarity: "legendary",
		title: "2 server boosts",
	},
	{
		art: "/art/tf2/supply-crate-key.webp",
		command: "!trade",
		description:
			"Your open trade listings are shown first and more often in the chat of our servers, even when you are offline. Players type the command to open the latest one.",
		rarity: "legendary",
		title: "Trade ads",
	},
	{
		art: "/art/tf2/disguise-kit.webp",
		command: "!skins",
		description:
			"Gain access to more player skins normal players don't have, and a fox tail for every class.",
		rarity: "legendary",
		title: "Player skins",
	},
	{
		art: "/art/tf2/spell-spectral-spectrum.webp",
		command: "!lt",
		description:
			"251 unusual taunt effects for your feet, hands, back and head, and 209 special effects. The 418 unusual hat effects are free for everyone.",
		rarity: "mythic",
		title: "Lost trails",
	},
	{
		art: "/art/tf2/unusualifier.webp",
		command: "!re",
		description:
			"Respawn in style striking particle effects around you. Gain access to more options than normal players.",
		rarity: "mythic",
		title: "Respawn effects",
	},
];

export const WEBSITE_PERKS: Perk[] = [
	{
		art: "/art/drawn/bubble.webp",
		description:
			"Upload up to 100 emotes to the website for everyone to use, instead of 5.",
		rarity: "rare",
		title: "100 emote slots",
	},
	{
		art: "/art/tf2/store-package.webp",
		description:
			"Have 60 open listings on the Outpost for titan.tf items and 60 for TF2 items, instead of 30 of each. If your Titan+ ends, the open ones stay open.",
		rarity: "epic",
		title: "60 open listings",
	},
	{
		art: "/art/drawn/horn.webp",
		description:
			"Switch on auto-bump for a listing and it goes back to the top of the Outpost every 30 minutes, also while you are offline.",
		rarity: "legendary",
		title: "Auto-bump",
	},
	{
		art: "/art/tf2/paint-australium-gold.webp",
		description:
			"Customize the colour of your name that appears across the website.",
		rarity: "epic",
		title: "Name color",
	},
	{
		art: "/art/tf2/directors-vision.webp",
		description:
			"Change the banner that appears on your profile to anything you like apart from the default options.",
		rarity: "epic",
		title: "Custom banner",
	},
	{
		art: "/art/tf2/conscientious-objector.webp",
		description:
			"Set a custom url that will allow others to visit your profile easily other than using your user id.",
		rarity: "epic",
		title: "Custom URL",
	},
	{
		art: "/assets/images/items/miscellaneous/chest.png",
		description:
			"A Legendary chest and a Pet Egg are put in your inventory every month, for as long as your Titan+ is active. The free trial does not include them, and you must be 18 or older to open chests and hatch eggs.",
		rarity: "legendary",
		title: "Monthly chest and Pet Egg",
	},
	{
		art: "/art/drawn/cans.webp",
		description:
			"Design your own theme: the scene, the colors, the fonts and a moving effect. Wear it on your profile, on the whole website or on both. Save up to 5 designs.",
		rarity: "mythic",
		title: "Your own theme",
	},
	{
		art: "/art/tf2/service-medal.webp",
		description:
			"Show off your shiny and exclusive Titan+ badge across the entire website.",
		rarity: "mythic",
		title: "Titan+ badge",
	},
];

/** Legacy manual TF2 key pricing (trade offer). */
export const KEY_PLANS = [
	{ keys: 1, months: 1, note: "" },
	{ keys: 3, months: 3, note: "Most popular" },
	{ keys: 10, months: 12, note: "Pay for 10 months, get 2 free" },
];
