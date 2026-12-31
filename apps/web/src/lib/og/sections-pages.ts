/**
 * More section share cards for lib/og/sections.ts: pages that were shared
 * with the site's default picture, and the two that sent a small product
 * picture, which Discord, Steam and X cut or blew up.
 */

export interface SectionCard {
	/** Alt text of the card. */
	alt: string;
	/** The card type in the Titan-blue tag ("Shop", "Arcade"). */
	kind: string;
	/** One line about the section, from the page's own description. */
	line: string;
	/** A picture under apps/web/public, cut to fill the panel. */
	picture: string;
	/** The picture is a 1200 x 630 stage behind the words, not a panel. */
	stage?: true;
	/** The section's name, as its page title says it. */
	title: string;
	/** Show the picture uncut, over a blur of itself (a gift card). */
	whole?: true;
}

const SCENES = "/landing/scenes";
/** Pictures put together from the site's own item art, 1120 x 1260. */
const PANELS = "/og/panels";
/** Photos of the pages themselves (scripts/ci/section-shots.mjs). */
const STAGES = "/og/sections";

/** Keys are paths without the leading slash. */
export const PAGE_CARDS = {
	apply: {
		alt: "Join the Titan staff team",
		kind: "Staff",
		line: "Apply to be a Titan moderator, admin, Hero or card designer, and see how it works.",
		picture: `${SCENES}/ammo-crate.webp`,
		title: "Join the staff team",
	},
	bank: {
		alt: "The bank on titan.tf",
		kind: "Bank",
		line: "Your credits, gems, lucky coins and reward tickets in one place: exchange them or send them to a friend.",
		picture: `${PANELS}/bank.webp`,
		title: "Bank",
	},
	bans: {
		alt: "Titan's ban board",
		kind: "Bans",
		line: "Every ban on Titan's TF2 servers and website: who, why, for how long and whether it is still active.",
		picture: `${SCENES}/heavy.webp`,
		title: "Ban Board",
	},
	"black-vs-white": {
		alt: "Black vs White: Titan's tug of war",
		kind: "Event",
		line: "Titan's tug of war: pick a side, earn XP on the TF2 servers and pull the rope to your end.",
		picture: `${SCENES}/halloween.webp`,
		title: "Black vs White",
	},
	blog: {
		alt: "The titan.tf blog",
		kind: "Blog",
		line: "Posts and articles from the team behind the Titan Team Fortress 2 servers.",
		picture: `${SCENES}/noticeboard.webp`,
		title: "Blog",
	},
	blueprints: {
		alt: "Blueprints on titan.tf",
		kind: "Crafting",
		line: "Craft items out of items you own, or trade 10 items up for a better one.",
		picture: `${SCENES}/excitement.webp`,
		title: "Blueprints",
	},
	chat: {
		alt: "Chat with Titan players",
		kind: "Community",
		line: "Chat with players on every Titan server, from the site or in the game.",
		picture: `${SCENES}/bleachers.webp`,
		title: "Chat",
	},
	chemistry: {
		alt: "Chemistry on titan.tf",
		kind: "Items",
		line: "Feed a Chemistry Set the copies it asks for and get that item back in a rarer quality.",
		picture: `${SCENES}/engineer.webp`,
		title: "Chemistry",
	},
	collection: {
		alt: "The Titan collection book",
		kind: "Collection",
		line: "A book of every item a player has slotted into it.",
		picture: `${SCENES}/line-up.webp`,
		title: "Collection",
	},
	contests: {
		alt: "Art contests on titan.tf",
		kind: "Contests",
		line: "Send in your own art, vote for the best picture and see the winners.",
		picture: `${SCENES}/winter-trio.webp`,
		title: "Art contests",
	},
	dailies: {
		alt: "Daily tasks on Titan",
		kind: "Daily tasks",
		line: "New tasks every day on the Titan servers and the website. Complete them to earn gems.",
		picture: `${SCENES}/noticeboard.webp`,
		title: "Daily tasks",
	},
	deathrun: {
		alt: "Deathrun records on Titan",
		kind: "Leaderboards",
		line: "The fastest runners on every Deathrun map, with their own best times.",
		picture: "/servers/covers/deathrun.webp",
		title: "Deathrun records",
	},
	gifts: {
		alt: "Titan gift card",
		kind: "Gifts",
		line: "Send a Titan+ gift pass or a gift card to another Titan player, or pick up an EXP pack.",
		picture: "/art/brand-cards/gift-card.png",
		title: "Gift Shop",
		whole: true,
	},
	gradient: {
		alt: "A named colour gradient on titan.tf",
		kind: "Easter egg",
		line: "A random named colour gradient on every visit. Copy its CSS or share the one you like.",
		picture: "/art/themes/dusk.webp",
		title: "Gradient",
	},
	helpers: {
		alt: "Helpers on Titan",
		kind: "Community",
		line: "Say who helped you when you were new, and see your own helper level.",
		picture: `${SCENES}/veterans.webp`,
		title: "Helpers",
	},
	hire: {
		alt: "Hire a player on Titan's Idle server",
		kind: "Hire",
		line: "Hire a player as a target on the Idle server, paid by the minute.",
		picture: `${SCENES}/line-up.webp`,
		title: "Player hire",
	},
	login: {
		alt: "Sign in to titan.tf",
		kind: "Titan",
		line: "Sign in with your Steam account: your inventory, your level and your friends.",
		picture: `${SCENES}/line-up.webp`,
		title: "Sign in",
	},
	mileage: {
		alt: "Mileage on Titan",
		kind: "Mileage",
		line: "Points for the days you play and for your anniversaries, and the looks you claim with them.",
		picture: "/landing/cafeteria.webp",
		title: "Mileage",
	},
	missions: {
		alt: "MvM missions on Titan",
		kind: "Mann vs. Machine",
		line: "Every MvM mission on Titan with its fastest team, and your own stars, times and chests.",
		picture: "/servers/covers/mvm.webp",
		title: "MvM missions",
	},
	pets: {
		alt: "Pets on titan.tf",
		kind: "Pets",
		line: "Every pet on Titan: the eggs it hatches from, how many there are, and the stadiums where pets fight.",
		picture: `${PANELS}/pets.webp`,
		title: "Pets",
	},
	plus: {
		alt: "Titan+ Access Pass",
		kind: "Titan+",
		line: "Titan+ keeps the Team Fortress 2 servers running and gives you perks in game and on the website.",
		picture: "/art/brand-cards/titan-plus-pass.png",
		title: "Titan+",
		whole: true,
	},
	promotions: {
		alt: "Promo codes on titan.tf",
		kind: "Promo code",
		line: "Type in a promo code and get its reward on Titan.",
		picture: `${SCENES}/excitement.webp`,
		title: "Promotions",
	},
	referrals: {
		alt: "Invite a friend to Titan",
		kind: "Referrals",
		line: "Invite a friend to Titan. You both get gems once they have played.",
		picture: `${SCENES}/winter-trio.webp`,
		title: "Referrals",
	},
	search: {
		alt: "Search titan.tf",
		kind: "Search",
		line: "Pages, players, items, maps, guilds, help and everything else on the site.",
		picture: `${SCENES}/kitchen.webp`,
		title: "Search",
	},
	support: {
		alt: "Titan support",
		kind: "Support",
		line: "Search for help, read the most asked questions, report a player or a bug, or open a ticket.",
		picture: `${SCENES}/engineer.webp`,
		title: "Support",
	},
	terms: {
		alt: "Terms of Service of titan.tf",
		kind: "Terms",
		line: "Your account, acceptable use, content you post, purchases and refunds, items and bans.",
		picture: `${SCENES}/veterans.webp`,
		title: "Terms of Service",
	},
	theme: {
		alt: "The theme maker on titan.tf",
		kind: "Themes",
		line: "Your scene, your colors, your fonts and a moving effect, for your profile and the whole website.",
		picture: `${STAGES}/theme.webp`,
		stage: true,
		title: "Design your theme",
	},
	"titan-2": {
		alt: "TITAN 2.0 on titan.tf",
		kind: "Update",
		line: "Player profiles, monthly seasons, guilds, birthdays, strikes and Store 2.0.",
		picture: "/landing/celebrations.webp",
		title: "TITAN 2.0",
	},
	tournament: {
		alt: "Battle of Titan.TF: a tournament of rounds",
		kind: "Tournament",
		line: "A tournament of rounds on the Titan servers. Each round has one task, and one player wins.",
		picture: `${SCENES}/bleachers.webp`,
		title: "Battle of Titan.TF",
	},
	weapons: {
		alt: "The Weapondex: every weapon on titan.tf",
		kind: "Weapondex",
		line: "Every weapon on Titan: who carries it, where it comes from and the tiers it can have.",
		picture: `${STAGES}/weapons.webp`,
		stage: true,
		title: "Weapondex",
	},
	"win-run": {
		alt: "Win runs on Titan servers",
		kind: "Win run",
		line: "Every round and MvM mission you win raises the reward, until you have lost too often.",
		picture: `${SCENES}/scout.webp`,
		title: "Win run",
	},
	wishlist: {
		alt: "Wishlists on titan.tf",
		kind: "Wishlist",
		line: "Your wishlist: the items you wish for, the most wanted first.",
		picture: "/landing/photos/risk-supply-chest-full.webp",
		title: "Wishlist",
	},
} as const satisfies Record<string, SectionCard>;
