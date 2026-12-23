// The class contracts the ladder starts with: two per rank, S Class to
// 100 Year Quest. Seeded once by `bun run --cwd apps/server
// contracts:seed-ranks` (./rank-contracts-seed.ts); staff edit them in the
// admin console afterwards and the seed never overwrites an edit.
//
// Objectives use LAW module codes of include/titan/law.inc that titan-law
// fires outside MvM, so every contract can be finished on Titan's own servers
// (MvM moved to renown.tf, and no plugin fires the boss codes;
// scripts/game/rank-contracts.test.ts checks every code), and the legacy
// parameter grammar (`soldier!SELF`, `onelife;N`: one point per streak past N
// kills in one life). Rewards pay through the legacy Display items (credits
// in dollars, XP and gems in units), the level-up chests and each contract's
// own title and name tag, which nothing else gives (./rank-contract-rewards.ts).
import type { ClassTier } from "@hype/contracts/contract-ranks";

export interface RankTaskSeed {
	description: string;
	goal: number;
	module: string;
	parameters?: string;
}

/** Level-up chests a rank pays, by rarity. */
export interface RankChests {
	epic?: number;
	legendary?: number;
	rare?: number;
}

export interface RankRewards {
	chests: RankChests;
	credits: number;
	gems: number;
	xp: number;
}

/**
 * What only this contract gives (#749): a title ("Title: <text>") and a name
 * tag ("Name Tag: <name>"), each with its in-game colour (hex, no #). Both
 * are untradable and not in the shop (./rank-contract-rewards.ts).
 */
export interface ContractTrophies {
	nameTag: { colour: string; name: string };
	title: { colour: string; text: string };
}

export interface RankContractSeed {
	description: string;
	name: string;
	/** Restock: chance per slot (%), copies on the board, days an offer stays. */
	offer: { chance: number; copies: number; days: number };
	rewards: RankRewards;
	tasks: RankTaskSeed[];
	tier: ClassTier;
	trophies: ContractTrophies;
}

/** Quality of a rank's titles and name tags. */
export const RANK_TROPHY_QUALITY: Readonly<Record<ClassTier, string>> = {
	grand: "Mythic",
	s: "Rare",
	ss: "Epic",
	sss: "Legendary",
	year10: "Exotic",
	year100: "Lost",
};

export const RANK_CONTRACT_AUTHOR = "Titan Guild";

/**
 * What each rank pays (#749), the same for both contracts of a rank. Sized
 * by the play time a rank takes (about 12, 30, 60, 100, 200 and 500 hours at
 * 125 to 150 kills an hour) against what quests pay for the same hours: a
 * rank pays more gems, credits and XP per hour than the rank below it, and
 * every rank beats quests (one quest per 3 hours: 100 gems, 2,000 XP).
 */
export const RANK_REWARDS: Readonly<Record<ClassTier, RankRewards>> = {
	grand: { chests: { legendary: 1 }, credits: 1500, gems: 7000, xp: 300_000 },
	s: { chests: { rare: 1 }, credits: 100, gems: 500, xp: 20_000 },
	ss: { chests: { epic: 1 }, credits: 300, gems: 1500, xp: 60_000 },
	sss: { chests: { epic: 2 }, credits: 750, gems: 3500, xp: 140_000 },
	year10: {
		chests: { legendary: 2 },
		credits: 4000,
		gems: 15_000,
		xp: 700_000,
	},
	year100: {
		chests: { legendary: 3 },
		credits: 12_000,
		gems: 35_000,
		xp: 2_000_000,
	},
};

const trophies = (
	title: string,
	titleColour: string,
	nameTag: string,
	tagColour: string
): ContractTrophies => ({
	nameTag: { colour: tagColour, name: nameTag },
	title: { colour: titleColour, text: title },
});

const CLASSES = [
	"scout",
	"soldier",
	"pyro",
	"demoman",
	"heavy",
	"engineer",
	"medic",
	"sniper",
	"spy",
] as const;

const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** One kill task per class: "Get 500 kills as Scout", and so on. */
const killsAsEachClass = (goal: number): RankTaskSeed[] =>
	CLASSES.map((cls) => ({
		description: `Get ${goal.toLocaleString("en-US")} kills as ${titleCase(cls)}`,
		goal,
		module: "kill",
		parameters: `${cls}!SELF`,
	}));

/** One point per streak of more than `kills` kills without dying. */
const streaks = (count: number, kills: number): RankTaskSeed => ({
	description: `Go on a ${kills + 1}-kill streak in one life ${count} times`,
	goal: count,
	module: "kill",
	parameters: `onelife;${kills}`,
});

const task = (module: string, goal: number, description: string) => ({
	description,
	goal,
	module,
});

export const RANK_CONTRACTS: readonly RankContractSeed[] = [
	{
		description:
			"Prove you belong on the upper floor: a week of steady fighting.",
		name: "Mountain Pass Bounty",
		offer: { chance: 100, copies: 10, days: 7 },
		rewards: RANK_REWARDS.s,
		tasks: [
			task("kill", 1500, "Get 1,500 kills"),
			task("capture_point", 60, "Capture 60 control points"),
			task("win_round", 40, "Win 40 rounds"),
		],
		tier: "s",
		trophies: trophies("Pass Warden", "8FA9B8", "Bounty Collector", "C9A66B"),
	},
	{
		description: "Keep the line standing while everyone else falls.",
		name: "Iron Wall",
		offer: { chance: 100, copies: 10, days: 7 },
		rewards: RANK_REWARDS.s,
		tasks: [
			task("heal", 250_000, "Heal 250,000 health"),
			task("deploy_ubercharge", 120, "Deploy 120 ÜberCharges"),
			task("win_round", 40, "Win 40 rounds"),
		],
		tier: "s",
		trophies: trophies("Iron Wall", "9AA3AD", "Shieldbearer", "6E8CA0"),
	},
	{
		description: "Two blades, no rest: fight from the ground and the air.",
		name: "Twin Blades",
		offer: { chance: 100, copies: 6, days: 7 },
		rewards: RANK_REWARDS.ss,
		tasks: [
			task("kill", 4000, "Get 4,000 kills"),
			task("kill_airborne", 200, "Kill 200 enemies in mid-air"),
			task("dominate", 60, "Dominate 60 players"),
			task("win_round", 100, "Win 100 rounds"),
		],
		tier: "ss",
		trophies: trophies("Twin Blade", "C0566E", "Skyreaper", "5885A2"),
	},
	{
		description: "Break every fort they build and take their ground.",
		name: "Siege of the Long Wall",
		offer: { chance: 100, copies: 6, days: 7 },
		rewards: RANK_REWARDS.ss,
		tasks: [
			task("damage", 2_500_000, "Deal 2,500,000 damage"),
			task("destroy_building", 400, "Destroy 400 buildings"),
			task("capture_point", 250, "Capture 250 control points"),
		],
		tier: "ss",
		trophies: trophies("Wallbreaker", "CF7336", "Long Wall Veteran", "A57545"),
	},
	{
		description: "Nobody stops you. Not for long, and not often.",
		name: "Crimson Tide",
		offer: { chance: 75, copies: 4, days: 7 },
		rewards: RANK_REWARDS.sss,
		tasks: [
			task("kill", 8000, "Get 8,000 kills"),
			streaks(40, 9),
			task("dominate", 150, "Dominate 150 players"),
			task("win_round", 200, "Win 200 rounds"),
		],
		tier: "sss",
		trophies: trophies("Crimson Tide", "B8383B", "Red Rampage", "D8484B"),
	},
	{
		description: "No fort holds against you and no push gets past you.",
		name: "Siegebreaker",
		offer: { chance: 75, copies: 4, days: 7 },
		rewards: RANK_REWARDS.sss,
		tasks: [
			task("destroy_building", 1000, "Destroy 1,000 buildings"),
			task("capture_point", 500, "Capture 500 control points"),
			task("kill_capper", 300, "Kill 300 enemies on the objective"),
			task("capture_block", 200, "Block 200 captures"),
		],
		tier: "sss",
		trophies: trophies("Siegebreaker", "E08A2E", "Fortfall", "7D4071"),
	},
	{
		description:
			"Master all nine. The Guild takes no specialists at this rank.",
		name: "The Nine Disciplines",
		offer: { chance: 50, copies: 2, days: 7 },
		rewards: RANK_REWARDS.grand,
		tasks: [...killsAsEachClass(800), task("win_round", 400, "Win 400 rounds")],
		tier: "grand",
		trophies: trophies("Master of Nine", "D9A441", "Grand Questor", "E7B53B"),
	},
	{
		description: "A month on the road, every map and every mode.",
		name: "The Grand Tour",
		offer: { chance: 50, copies: 2, days: 7 },
		rewards: RANK_REWARDS.grand,
		tasks: [
			task("kill", 12_000, "Get 12,000 kills"),
			task("capture_point", 800, "Capture 800 control points"),
			task("capture_flag", 150, "Capture 150 flags"),
			task("win_round", 500, "Win 500 rounds"),
			streaks(60, 14),
		],
		tier: "grand",
		trophies: trophies("Grand Tourer", "2F9E8F", "World Walker", "729E42"),
	},
	{
		description:
			"The contract nobody has finished in ten years. Two months, no shortcuts.",
		name: "The Decade Hunt",
		offer: { chance: 25, copies: 1, days: 7 },
		rewards: RANK_REWARDS.year10,
		tasks: [
			task("kill", 25_000, "Get 25,000 kills"),
			task("dominate", 600, "Dominate 600 players"),
			streaks(100, 14),
			task("top_damage", 200, "Finish 200 rounds in the top three for damage"),
			task("win_round", 1000, "Win 1,000 rounds"),
		],
		tier: "year10",
		trophies: trophies("The Relentless", "E0603F", "Decade Hunter", "F2695C"),
	},
	{
		description: "Keep a whole army alive for two months straight.",
		name: "The Unbroken Line",
		offer: { chance: 25, copies: 1, days: 7 },
		rewards: RANK_REWARDS.year10,
		tasks: [
			task("heal", 4_000_000, "Heal 4,000,000 health"),
			task("deploy_ubercharge", 2000, "Deploy 2,000 ÜberCharges"),
			task("absorb_damage", 1_500_000, "Absorb 1,500,000 damage"),
			task("win_round", 1000, "Win 1,000 rounds"),
		],
		tier: "year10",
		trophies: trophies("Unbroken", "4FB3A9", "Lifeline", "E25B8A"),
	},
	{
		description:
			"The oldest contract on the market. Many took it. Nobody came back with it done.",
		name: "The Hundred Year Hunt",
		offer: { chance: 10, copies: 1, days: 7 },
		rewards: RANK_REWARDS.year100,
		tasks: [
			task("kill", 60_000, "Get 60,000 kills"),
			streaks(250, 19),
			task("dominate", 1500, "Dominate 1,500 players"),
			task("top_damage", 600, "Finish 600 rounds in the top three for damage"),
			task("kill_capper", 2000, "Kill 2,000 enemies on the objective"),
			task("win_round", 3000, "Win 3,000 rounds"),
		],
		tier: "year100",
		trophies: trophies("Hundred Year Legend", "19C3E6", "Centurion", "0BB2D4"),
	},
	{
		description: "Every class, to the end. A legend in all nine.",
		name: "Century of the Nine",
		offer: { chance: 10, copies: 1, days: 7 },
		rewards: RANK_REWARDS.year100,
		tasks: [
			...killsAsEachClass(5000),
			task("win_round", 3000, "Win 3,000 rounds"),
		],
		tier: "year100",
		trophies: trophies("Ninefold Legend", "8C7AE6", "Century Master", "36D1B8"),
	},
];
