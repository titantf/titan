// Titan Plus perk catalogue (marketing copy from plus.php). It lists only
// what the servers and the website provide today: game perks name the command
// that uses them, website perks apply on their own. The list is pinned against
// the plugins and economy/titan-plus.mdx by scripts/game/docs-gen.test.ts.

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
		description:
			"Show off your Plus status with the exclusive pink ❤ displayed in front of your name in chat.",
		rarity: "rare",
		title: "Exclusive tag",
	},
	{
		art: "/art/tf2/mann-co-cap.webp",
		description:
			'The status on the info hud shown to other players when they look at you is "Titan+" instead of "Player".',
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
		command: "!tag, !tcolor",
		description:
			"Create your very own chat tag that will appear beside your name in chat, and it's up to you to decide its color.",
		rarity: "epic",
		title: "Custom tag",
	},
	{
		art: "/art/tf2/paint-team-spirit.webp",
		command: "!hudcolor",
		description:
			"Change the color of your info hud shown to other players when they look at you.",
		rarity: "epic",
		title: "Target HUD",
	},
	{
		art: "/art/tf2/spell-footprints.webp",
		command: "!ctrail, !ctc",
		description:
			"Make your very own unique trail where you decide what color it should be.",
		rarity: "epic",
		title: "Trails+",
	},
	{
		art: "/art/tf2/tour-of-duty-ticket.webp",
		description:
			"The last free slots of every server are kept for Titan+ members and staff, so you can join when it is full for everyone else.",
		rarity: "legendary",
		title: "Reserved slots",
	},
	{
		art: "/art/tf2/supply-crate-key.webp",
		command: "!trade",
		description:
			"Your open trade listings are posted to the chat of the server you play on. Players type the command to open the latest one.",
		rarity: "legendary",
		title: "Trade ads",
	},
	{
		art: "/art/tf2/disguise-kit.webp",
		command: "!skins",
		description: "Gain access to more player skins normal players don't have.",
		rarity: "legendary",
		title: "Player skins",
	},
	{
		art: "/art/tf2/balloonicorn.webp",
		command: "!pets",
		description:
			"95 more companions to follow you to the battlefield. 40 other pets are free for everyone.",
		rarity: "legendary",
		title: "Pets",
	},
	{
		art: "/art/tf2/spell-spectral-spectrum.webp",
		command: "!lt",
		description:
			"Stand out in the crowd with special eye catching particles around you.",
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
		art: "/art/tf2/paint-australium-gold.webp",
		description:
			"Customize the color of your name that appears across the website.",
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
