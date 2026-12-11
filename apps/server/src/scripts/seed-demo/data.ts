// Static demo content: people and copy (the store catalogue is in
// catalogue.ts). Deterministic by design.
export interface DemoPerson {
	bio: string;
	country: string;
	key: string;
	name: string;
	role: "user" | "mod" | "admin" | "root";
	status: string;
	/** Custom handle (settings/general `username`). */
	username: string;
}

const PEOPLE: [string, DemoPerson["role"], string, string][] = [
	["Titan", "root", "SG", "Running the servers since 2014."],
	["Vexillum", "admin", "US", "Map maker, bug squasher."],
	["Halcyon", "admin", "GB", "Events + community."],
	["Moxie", "mod", "DE", "Ask me about the rules."],
	["Brickwall", "mod", "CA", "MvM veteran. Medic main."],
	["Nightjar", "mod", "AU", "Late-night moderator."],
	["Pyrolysis", "user", "US", "W+M1 enjoyer."],
	["Sir Sandvich", "user", "GB", "Heavy is credit to team."],
	["Kritzkrieg", "user", "FR", "Uber ready!"],
	["Scrap Baron", "user", "NL", "Trading since the crate days."],
	["Lumen", "user", "SE", "Dodgeball grinder."],
	["Ragequit Rita", "user", "US", ""],
	["Cloaked Carl", "user", "PL", "Spy main, sorry."],
	["Tankbuster", "user", "BR", "Titanium Tank or bust."],
	["Mannco Max", "user", "US", "Collector. Every chest, every season."],
	["Bonk Boy", "user", "MX", "Scout. Fast. Loud."],
	["Ubersaw Uli", "user", "AT", ""],
	["Wrangler", "user", "NZ", "Engie nests are an art form."],
	["Jarate Jen", "user", "IE", "Sniper / support."],
	["Huntsman Hal", "user", "CA", ""],
	["Minicrit", "user", "FI", "Small damage, big dreams."],
	["Blutarch", "user", "ES", "BLU forever."],
	["Redmond", "user", "IT", "RED forever."],
	["Saxton", "user", "AU", "VSH regular."],
	["Merasmus", "user", "RO", "Magic! Wizard stuff!"],
	["Zepheniah", "user", "PT", ""],
	["Gray Mann", "user", "US", "Robots are people too."],
	["Hale Yeah", "user", "DK", ""],
	["Sentry Sam", "user", "NO", "Lvl 3 or nothing."],
	["Payload Pat", "user", "BE", "Push the cart!"],
	["Crit-a-Cola", "user", "CZ", ""],
	["Medigun Mo", "user", "TR", "Pocket for hire."],
	["Backstab Bea", "user", "KR", ""],
	["Griefer Gus", "user", "RU", ""],
	["Spammer Steve", "user", "US", ""],
	["Afk Andy", "user", "IN", "brb"],
	["Kaboom Kim", "user", "JP", "Demoknight tide turner."],
	["Lucky Lou", "user", "SG", "Coinflip legend (allegedly)."],
	["Quiet Quinn", "user", "CH", ""],
	["Newbie Nate", "user", "US", "Just joined, hi!"],
];

const STATUSES = [
	"Playing MvM",
	"Grinding the battle pass",
	"Trading — DM me",
	"Looking for a medic",
	"Away",
	"",
];

export const DEMO_PEOPLE: DemoPerson[] = PEOPLE.map(
	([name, role, country, bio], i) => {
		const n = String(i).padStart(2, "0");
		return {
			bio,
			country,
			key: i === 0 ? "root" : `u${n}`,
			name,
			role,
			status: STATUSES[i % STATUSES.length] ?? "",
			username: name.toLowerCase().replace(/[^a-z0-9]/gu, ""),
		};
	}
);

/** Base for deterministic SteamID64s (account ids 900000001+). */
const STEAMID64_BASE = 76_561_197_960_265_728n;
export const demoSteamId = (index: number): string =>
	String(STEAMID64_BASE + 900_000_001n + BigInt(index));

/** Placeholder avatar served from apps/web/public/demo/avatars. */
export const demoAvatar = (index: number): string =>
	`/demo/avatars/${String(index % 12).padStart(2, "0")}.svg`;

/** Placeholder banner path under apps/web/public/demo (see `Seeder.asset`). */
export const demoBanner = (index: number): string =>
	`banners/${String(index % 6).padStart(2, "0")}.svg`;

/* -------------------------------------------------------------------------- */
/* Copy                                                                       */
/* -------------------------------------------------------------------------- */
export const FORUM_CATEGORIES = [
	{
		color: "3b82f6",
		description: "Server news, updates and official announcements.",
		icon: "megaphone",
		name: "Announcements",
		priority: 100,
	},
	{
		color: "22c55e",
		description: "Talk about anything TF2 and titan.tf.",
		icon: "messages-square",
		name: "General Discussion",
		priority: 90,
	},
	{
		color: "f97316",
		description: "Strategies, tours and robots.",
		icon: "bot",
		name: "Mann vs. Machine",
		priority: 80,
	},
	{
		color: "eab308",
		description: "Buying, selling and price checks.",
		icon: "repeat",
		name: "Trading",
		priority: 70,
	},
	{
		color: "ef4444",
		description: "Found a bug? Tell us how to reproduce it.",
		icon: "bug",
		name: "Bug Reports",
		priority: 60,
	},
	{
		color: "a855f7",
		description: "Ideas for maps, items and features.",
		icon: "lightbulb",
		name: "Suggestions",
		priority: 50,
	},
];

export const THREAD_TITLES = [
	"Welcome to the new titan.tf!",
	"Patch 4.2 is live — full changelog inside",
	"Best class for Titanium Tank waves?",
	"Rate my loadout",
	"Price check: Okami Trail",
	"Lobby keeps disconnecting on wave 5",
	"Suggestion: weekly dodgeball tournament",
	"Who wants to run Mannslaughter tonight?",
	"Scoreboard overlaps the HUD at 4:3",
	"Show off your collection book",
	"The case for more Medieval servers",
	"Giveaway etiquette — let's talk",
	"Tips for new players (please add yours)",
	"Coinflip odds explained",
	"Map request: koth_harvest_final remix",
	"Trading card series 2 when?",
	"Raid night recap",
	"Server crash during boss wave",
];

export const LOREM = [
	"Had a blast on the servers last night. The new wave layout is brutal but fair — took us three tries to clear it.",
	"Not sure if this is intended, but the upgrade station sometimes refunds the wrong amount after a wave loss.",
	"Huge thanks to the staff team for the quick fix. Everything feels much smoother now.",
	"Anyone else think the medic cry is a little too loud? Love it otherwise.",
	"I've been collecting since 2016 and this is the first time I've completed a full series. Feels good.",
	"Pro tip: stack the crit canteens before the tank spawns, then focus the giants.",
	"Can we get a server in South America? Ping is rough from here.",
	"The patch notes say the bug was fixed but I can still reproduce it on mvm_coaltown.",
	"Looking for a consistent group for advanced tours. Weeknights, EU time.",
	"Just pulled a Mythic trail out of a supply chest. RNG finally loves me.",
];

export const CHAT_LINES = [
	"gg everyone",
	"anyone up for MvM?",
	"need a medic on red",
	"that tank was huge lol",
	"who's hosting the raid tonight?",
	"just hit level 50!",
	"trading: Fire Trail for Kirby Trail + add",
	"the new map is sick",
	"brb",
	"lfg advanced tour, 2 slots left",
	"thanks for the giveaway!",
	"coinflip anyone? 5 credits",
];

/**
 * Host for fields that must be https URLs (emotes, workshop media). It does
 * not resolve: the e2e suite serves these paths from apps/web/public/demo
 * (`page.route`), browsers elsewhere show the image fallback.
 */
export const DEMO_CDN = "https://cdn.example.com/hype-demo";
export const demoCdn = (path: string) => `${DEMO_CDN}/${path}`;
