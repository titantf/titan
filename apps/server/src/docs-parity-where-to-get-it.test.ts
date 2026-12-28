// The Where to get it and Rarities pages (apps/fumadocs/content/docs/economy):
// every chance on them is worked out from the rules the server rolls with, and
// the robot heads from the game plugin's. Pure: no database.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ART_DROPS, ART_PIECES_EACH } from "@hype/contracts/art-pieces";
import {
	BLUEPRINT_DROPS,
	BLUEPRINT_ITEMS,
} from "@hype/contracts/blueprint-items";
import {
	CHEMISTRY_RARITIES,
	CHEMISTRY_RULES,
} from "@hype/contracts/chemistry-rules";
import { FARM_CROPS, FARM_RULES } from "@hype/contracts/farm-catalog";
import {
	ITEM_QUALITIES,
	NEVER_DROPPED_QUALITIES,
	qualityHex,
} from "@hype/contracts/items";
import { PET_FOODS } from "@hype/contracts/pets/care";
import { CHEST_EGG_ONE_IN } from "@hype/contracts/pets/chest-eggs";
import {
	EGG_DROPS,
	EGG_PLAY_MINUTES,
	PET_EGGS_PER_DAY,
} from "@hype/contracts/pets/egg-drops";
import { RANDOM_WEAPON_DEFAULTS } from "@hype/contracts/random-weapons";
import { UNUSUAL_TITLE_CHANCE_PCT } from "@hype/contracts/unusual-effects";
import {
	FRAGMENT_CARD_RARITY,
	FRAGMENT_CONSUMABLE_ODDS,
	FRAGMENT_ROLLS,
	MVM_RECORD_REWARDS,
	TEAM_CONTRACT_REWARDS,
	WEEKLY_REWARD_TIERS,
} from "@hype/game-contract";
import { CONTAINERS } from "@/services/game/economy/loot-containers";
import { TIMER_ODDS } from "@/services/game/economy/loot-rolls";
import { CHEST_UPGRADE_CHANCE_PCT } from "@/services/inventory/chest-reel";
import { PET_ITEMS } from "@/services/inventory/pet-items";
import { STREAK_CHEST } from "@/services/progression/streak-chest";
import { doc, usd } from "@/testing/docs";

const SCRIPTING = join(
	import.meta.dir,
	"../../../game/tf/addons/sourcemod/scripting"
);
const read = (path: string) => readFileSync(join(SCRIPTING, path), "utf8");

const where = doc("economy/where-to-get-it.mdx");
const rarities = doc("economy/rarities.mdx");
const robots = doc("servers/robot-weapons.mdx");

const ROW_END = / \|$/u;
const HEAD_ODDS = /base\[HEADS_SIZES\] = \{ ([^}]+) \}/u;
const HEADS_MOST = /CreateConVar\("titan_mvm_heads_player", "(\d+)"/u;
const SPACES = /\s+/gu;
const RARITY_ROW =
	/^\| (\d+) \| \*\*(\w+)\*\* \| <span style=\{\{ color: "#(\w{6})" \}\}>■<\/span> [\w ]+ \(`#(\w{6})`\) \|/gmu;

const oneIn = (times: number) => `1 in ${times.toLocaleString("en-US")}`;

/** The rows of one item in the big table, by its name in bold. */
const rowsOf = (item: string) => {
	const lines = where.split("\n");
	const start = lines.findIndex((line) => line.startsWith(`| **${item}** |`));
	if (start === -1) {
		throw new Error(`No row "${item}" on the page`);
	}
	const next = lines.findIndex(
		(line, index) => index > start && !line.startsWith("| |")
	);
	return lines.slice(start, next).join("\n");
};

/** The chance (last cell) of the row of `item` that has `way` in it. */
const chanceOf = (item: string, way: string) => {
	const line = rowsOf(item)
		.split("\n")
		.find((text) => text.includes(way));
	if (!line) {
		throw new Error(`No way "${way}" to get "${item}" on the page`);
	}
	return line.split(" | ").at(-1)?.replace(ROW_END, "") ?? "";
};

describe("where to get it: from play on a server", () => {
	test("the 20-minute rolls", () => {
		const { card, item } = TIMER_ODDS;
		const { timer } = BLUEPRINT_DROPS;
		for (const [name, odds] of [
			["Any item", item],
			["Trading card", card],
			["Blueprint", timer],
		] as const) {
			expect(chanceOf(name, "Play on a Titan server")).toStartWith(
				`${oneIn(odds.weekday)} every 20 minutes, ${oneIn(odds.weekend)} on Saturdays and Sundays`
			);
		}
		expect(chanceOf("Blueprint", "MvM mission")).toBe(
			oneIn(BLUEPRINT_DROPS.mission)
		);
	});

	test("trash bags and cardboard boxes", () => {
		for (const [way, kind] of [
			["trash bag", "trashBag"],
			["cardboard box", "cardboardBox"],
		] as const) {
			const { odds } = CONTAINERS[kind];
			expect(Object.values(odds).reduce((sum, part) => sum + part, 0)).toBe(
				100
			);
			expect(chanceOf("Any item", way)).toBe(`${odds.item}%`);
			expect(chanceOf("Trading card", way)).toBe(`${odds.card}%`);
		}
	});

	test("pet eggs", () => {
		const chance = (way: string) => chanceOf("Pet Egg", way);
		expect(chance("Play on a team")).toBe(
			`${oneIn(EGG_DROPS.play.oneIn)} every ${EGG_PLAY_MINUTES} minutes`
		);
		for (const [way, source] of [
			["trash bag", "container"],
			["mission", "mission"],
			["giant robot", "specialRobot"],
			["Legend robot", "legendRobot"],
		] as const) {
			expect(chance(way)).toBe(oneIn(EGG_DROPS[source].oneIn));
		}
		expect(chance("rarity chest")).toStartWith(
			`${oneIn(CHEST_EGG_ONE_IN)}, in place of the item`
		);
		expect(chance("defeated Legend")).toStartWith(
			`${oneIn(EGG_DROPS.legendDefeat.oneIn)}. Up to ${PET_EGGS_PER_DAY} eggs a day`
		);
	});

	test("team contracts", () => {
		const rewards = TEAM_CONTRACT_REWARDS;
		expect(rewards.epicItemPercent).toBe(100);
		expect(chanceOf("Any item", "Team Contract")).toBe(
			`Easy ${rewards.easyItemPercent}%, Normal ${rewards.normalItemPercent}%, Hard ${rewards.hardItemPercent}%, a goal contract always`
		);
	});

	test("supply fragments", () => {
		const {
			Chest_SupplyChest_Fragment: chest,
			Chest_SupplyDrop_Fragment: drop,
		} = FRAGMENT_ROLLS;
		const range = ([least, most]: readonly [number, number]) =>
			`${least} to ${most}`;
		for (const [way, rolls] of [
			["Supply Drop Fragment", drop],
			["Supply Chest Fragment", chest],
		] as const) {
			expect(chanceOf("Consumable", way)).toBe(
				`${range(rolls.consumables)}, always`
			);
			expect(chanceOf("Trading card", way)).toBe(range(rolls.cards));
		}
	});
});

describe("where to get it: weapons and heads", () => {
	test("the weapon rows say the same as the Robot weapons page", () => {
		for (const [robot, way] of [
			["Normal robot", "Destroy a robot in MvM"],
			["Overclocked", "an Overclocked robot in MvM"],
			["Australium", "an Australium robot in MvM"],
		] as const) {
			const rates = new RegExp(
				`^\\| ${robot} \\| (\\S+%) \\| (\\S+%) \\|$`,
				"mu"
			);
			const [, normal, giant] = rates.exec(robots) ?? [];
			expect(normal).toBeDefined();
			expect(chanceOf("Weapon", way)).toBe(`${normal}, a giant ${giant}`);
		}
		expect(robots).toContain("| Cursed | 100% | 100% |");
		expect(chanceOf("Weapon", "a Cursed robot in MvM")).toBe("Always");
		const { chests, finds } = RANDOM_WEAPON_DEFAULTS;
		expect(chanceOf("Weapon", "Play actively")).toBe(
			`${finds.chancePct}% every ${finds.blockSeconds / 60} minutes, up to ${finds.perDay} a day`
		);
		expect(chanceOf("Weapon", "rarity chest")).toBe(
			`${chests.chancePct}%, in place of the item`
		);
	});

	test("robot heads", () => {
		const base = HEAD_ODDS.exec(read("titan-mvm/heads-pure.sp"))?.[1];
		const [robot = 0, giant = 0, boss = 0, buster = 0] = (base ?? "")
			.split(",")
			.map((perMille) => Number(perMille) / 10);
		expect(boss).toBe(100);
		const most = HEADS_MOST.exec(read("titan-mvm/heads.sp"))?.[1];
		expect(chanceOf("Robot head", "Destroy a robot")).toBe(
			`${robot}%, a giant ${giant}%, a Sentry Buster ${buster}%, a boss always. Charged robots more often. Up to ${most} per mission, or per map on normal servers`
		);
		// The special robots of normal servers (`guest`) leave heads too.
		expect(read("titan-mvm/heads.sp")).toContain("(guest || (Extras_MapOk()");
	});
});

describe("where to get it: chests, sets and seeds", () => {
	test("the chests of the week and of the post streak", () => {
		expect(chanceOf("Chest", "Day 7")).toBe(
			`Always an ${STREAK_CHEST.quality} chest`
		);
		const hours = WEEKLY_REWARD_TIERS.map((tier) => tier.hours);
		const way = `of ${hours[0]}, ${hours[1]} or ${hours[2]} hours`;
		const chests = WEEKLY_REWARD_TIERS.map((tier) =>
			tier.items
				.filter(({ name }) => name.endsWith("Chest"))
				.map(({ quality }) => quality)
				.toSorted()
		);
		expect(chests).toEqual([["Epic"], ["Legendary"], ["Epic", "Legendary"]]);
		expect(chanceOf("Chest", way)).toBe(
			"Always: an Epic chest, a Legendary chest, or both"
		);
		const fragments = WEEKLY_REWARD_TIERS.map(
			(tier) => tier.items.find(({ name }) => name.endsWith("Fragment"))?.qty
		);
		expect(chanceOf("Supply fragment", way)).toBe(
			`Always ${fragments[0]}, ${fragments[1]} or ${fragments[2]} Supply Drop Fragments`
		);
	});

	test("the chests of MvM missions", () => {
		const { map, stars, weekly, wr } = MVM_RECORD_REWARDS;
		const given = new Set<string>([
			...Object.values(stars),
			map.chest,
			wr.chest,
			...weekly.places.map(({ chest }) => chest),
		]);
		expect([...given].toSorted()).toEqual([
			"Common",
			"Epic",
			"Legendary",
			"Rare",
			"Uncommon",
		]);
		const link =
			"[MvM record rewards](/docs/getting-started/levels#mvm-record-rewards)";
		expect(chanceOf("Chest", "ranked MvM mission")).toBe(
			`Always, Common to Legendary. See ${link}`
		);
		const chests = doc("economy/chests.mdx").replaceAll(SPACES, " ");
		expect(chests).toContain(`from Common to Legendary (${link})`);
	});

	test("what an opened chest gives", () => {
		const up = CHEST_UPGRADE_CHANCE_PCT;
		expect(chanceOf("Hat or misc item", "rarity chest")).toBe(
			`${100 - up}% the rarity of the chest, ${up}% one higher`
		);
		expect(rarities.replaceAll(SPACES, " ")).toContain(
			`its own rarity in **${100 - up}%** of the rolls and of the next rarity up in **${up}%**`
		);
		expect(chanceOf("Title item", "Open a chest")).toEndWith(
			`in ${UNUSUAL_TITLE_CHANCE_PCT}%`
		);
	});

	test("Chemistry Sets", () => {
		const { chestDrop, shop } = CHEMISTRY_RULES;
		const odds = CHEMISTRY_RARITIES.map(
			(rarity) =>
				[rarity, oneIn(1_000_000 / chestDrop.perMillion[rarity])] as const
		);
		expect(
			chanceOf("Chemistry Set", `Open a ${chestDrop.chestQuality} chest`)
		).toBe(odds.map(([rarity, chance]) => `${rarity} ${chance}`).join(", "));
		for (const [rarity, chance] of odds) {
			expect(rarities).toContain(`| **${rarity}** | ${chance} |`);
		}
		expect(chanceOf("Chemistry Set", `Buy a ${shop.rarity} set`)).toBe(
			`${shop.gems.toLocaleString("en-US")} gems`
		);
	});

	test("seeds and crops", () => {
		const rules = FARM_RULES;
		expect(chanceOf("Seed", "Play on a Titan server")).toBe(
			`${oneIn(rules.playFindOdds)} every ${rules.playRollSeconds / 60} minutes, up to ${rules.playFindsPerDay} a day`
		);
		expect(chanceOf("Seed", "Check in")).toBe(
			`Always ${rules.checkInSeeds} a day`
		);
		expect(chanceOf("Seed", "Harvest a crop")).toStartWith(
			`${rules.seedBackPercent}% `
		);
		const prices = FARM_CROPS.map((crop) => crop.priceCents);
		expect(chanceOf("Seed", "Seed Shop")).toBe(
			`${usd(Math.min(...prices))} to ${usd(Math.max(...prices))}`
		);
		const items = FARM_CROPS.map((crop) => crop.itemPermille / 10);
		expect(rules.expPackPercent).toBe(10);
		expect(chanceOf("Hat or misc item", "Harvest a crop")).toBe(
			`${Math.min(...items)}% to ${Math.max(...items)}%, by crop. One in ten of these is an EXP pack`
		);
	});
});

describe("where to get it: pets and art", () => {
	test("pet food and pet titles", () => {
		const foods = new Set<string>(
			Object.values(PET_FOODS).map(({ name }) => name)
		);
		const prices = PET_ITEMS.filter(({ name }) => foods.has(name)).map(
			({ price }) => price
		);
		expect(prices).toHaveLength(foods.size);
		expect(chanceOf("Pet food", "Buy it")).toBe(
			`${usd(Math.min(...prices))} to ${usd(Math.max(...prices))} credits`
		);
		expect(chanceOf("Pet Title", "open a chest")).toEndWith(
			`in ${UNUSUAL_TITLE_CHANCE_PCT}%`
		);
	});

	test("art pieces", () => {
		const { minutesPerPiece, mission, roundMinutesMax } = ART_DROPS;
		expect(chanceOf("Art piece", "Play a round")).toBe(
			`One every ${minutesPerPiece} minutes of finished rounds on average. A round counts for ${roundMinutesMax} minutes at most`
		);
		expect(chanceOf("Art piece", "MvM mission")).toBe(oneIn(mission));
		expect(ART_PIECES_EACH).toBe(9);
		expect(chanceOf("Finished artwork", "its nine")).toBe("Always");
	});
});

describe("rarities", () => {
	test("all of them, in order, with their colours", () => {
		const listed = [...rarities.matchAll(RARITY_ROW)].map((match) =>
			match.slice(1)
		);
		expect(listed).toEqual(
			ITEM_QUALITIES.map((quality, index) => [
				String(index + 1),
				quality,
				qualityHex(quality),
				qualityHex(quality),
			])
		);
		expect([...NEVER_DROPPED_QUALITIES].toSorted()).toEqual([
			"Divine",
			"Grand",
			"Holy",
			"Iconic",
			"Titanium",
		]);
	});

	test("the chance of each rarity", () => {
		// Each table row holds from its `min` up to the next one's, out of 100.
		const cards = new Map(
			FRAGMENT_CARD_RARITY.map(({ min, quality }, index) => [
				quality,
				(FRAGMENT_CARD_RARITY[index - 1]?.min ?? 101) - Math.max(min, 1),
			])
		);
		const consumables = new Map(
			FRAGMENT_CONSUMABLE_ODDS.map(({ perMillion, quality }) => [
				quality,
				perMillion / 10_000,
			])
		);
		const weights = BLUEPRINT_ITEMS.reduce(
			(sum, { weight }) => sum + weight,
			0
		);
		const blueprints = new Map<string, number>();
		for (const { quality, weight } of BLUEPRINT_ITEMS) {
			blueprints.set(
				quality,
				(blueprints.get(quality) ?? 0) + (weight * 100) / weights
			);
		}
		const cell = (share: number | undefined) => (share ? `${share}%` : "Never");
		for (const quality of consumables.keys()) {
			// An item with a price is rolled as a card is (loot-rolls.ts).
			const cells = [cards, cards, consumables, blueprints].map((shares) =>
				cell(shares.get(quality))
			);
			expect(rarities).toContain(`| **${quality}** | ${cells.join(" | ")} |`);
		}
	});
});
