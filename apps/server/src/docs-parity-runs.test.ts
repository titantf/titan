// The docs on MvM runs (stars, credit grades, record rewards, ranked runs) and
// on Legends quote numbers that live in three places: the contracts, the loot
// tables of the server and the defaults of the plugins. Change a number and
// its page together.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	LEGEND_COUNT,
	LEGEND_HEAL_SHARE,
	LEGEND_MAX_HIT,
	LEGEND_NUMERALS,
	LEGEND_TIERS,
} from "@hype/contracts/legends-hunt";
import {
	LEGEND_LIFE_DROPS_PER_DAY,
	LEGEND_LIFE_MIN_DAMAGE,
	LEGEND_LIFE_MIN_SHARE,
	LEGEND_LOOT_FINAL_BLOW,
	LEGEND_LOOT_MIN_DAMAGE,
	LEGEND_LOOT_PLACES,
	LEGEND_LOOT_REST,
	legendLootMultiplier,
} from "@hype/contracts/legends-loot";
import {
	ECONOMY_XP_BASE,
	MVM_AFK,
	MVM_CREDIT_GRADES,
	MVM_RATING,
	MVM_RECORD_REWARDS,
	MVM_SHORT_MISSION,
	type MvmStars,
} from "@hype/game-contract";
import { Glob } from "bun";
import { givesRandomItem } from "@/services/commerce/random-items";
import { LEGEND_EGG_ITEMS } from "@/services/inventory/released-items";
import {
	defeatTable,
	LIFE_LUCK,
	type LootRow,
	lootOdds,
	luckOf,
	luckyWeight,
} from "@/services/legends/loot-roll";
import { doc, usd } from "@/testing/docs";

const GAME = join(import.meta.dir, "../../../game");
const SCRIPTING = join(GAME, "tf/addons/sourcemod/scripting");
const read = (path: string) =>
	readFileSync(join(SCRIPTING, path), "utf8").replaceAll("\r\n", "\n");

const AFK_PERCENT = /^#define WAVE_AFK_PERCENT\s+(\d+)/mu;
const TIMES_AGAIN = /^#define TIMES_AGAIN\s+([\d.]+)/mu;
/** The settings of the plugin that the Legends page quotes. */
const QUOTED_SETTINGS =
	/titan_legends_(?:egg|max_active|normal_|story_maps|interval)/u;

const found = (pattern: RegExp, source: string): string => {
	const value = pattern.exec(source)?.[1];
	if (value === undefined) {
		throw new Error(`Not in the source any more: ${pattern}`);
	}
	return value;
};
/** A page on one line, so that a new line break never fails a test. */
const flat = (page: string) => page.replaceAll(/\s+/gu, " ");
const row = (...cells: (string | number)[]) => `| ${cells.join(" | ")} |`;
const count = (n: number) => n.toLocaleString("en-US");
/** 0.045 as "4.5%", with at most `digits` behind the point. */
const percent = (chance: number, digits = 4) =>
	`${Number((chance * 100).toFixed(digits))}%`;

const levels = doc("getting-started/levels.mdx");
const levelsText = flat(levels);
const boards = flat(doc("community/leaderboards.mdx"));
const events = doc("community/events.mdx");
const legends = doc("servers/legends.mdx");
const legendsText = flat(legends);

const MISSION_XP = ECONOMY_XP_BASE.missionCompleted;
const missionShare = (share: number) => count(Math.round(MISSION_XP * share));
const bonusCells = (share: number) => [
	share ? `**+${percent(share)}**` : "none",
	missionShare(share),
];

describe("MvM mission ratings", () => {
	test("the time, bonus and XP of each star", () => {
		const { percentiles, starBonus } = MVM_RATING;
		for (const [i, share] of percentiles.entries()) {
			const stars = (5 - i) as MvmStars;
			expect(levels).toContain(
				row(stars, `the fastest ${share}%`, ...bonusCells(starBonus[stars]))
			);
		}
		expect(levels).toContain(
			row(1, "any finished mission", ...bonusCells(starBonus[1]))
		);
	});

	test("the money, bonus and XP of each credit grade", () => {
		const { creditBonus, gradeFrom } = MVM_RATING;
		for (const grade of MVM_CREDIT_GRADES) {
			const from = gradeFrom[grade];
			let money = `${percent(from)} or more`;
			if (from === 1) {
				money = "all of it";
			} else if (from === 0) {
				money = "less";
			}
			expect(levels).toContain(
				row(grade, money, ...bonusCells(creditBonus[grade]))
			);
		}
	});

	test("the rules around them", () => {
		const { clearsNeeded, creditBonus, minWaveShare, paidPerDay, starBonus } =
			MVM_RATING;
		expect(levelsText).toContain(
			`on top of the ${count(MISSION_XP)} XP for the mission`
		);
		expect(levelsText).toContain(
			`adds up to **+${percent(starBonus[5] + creditBonus["A+"])}** of the mission's XP`
		);
		expect(levelsText).toContain(`Until there are ${clearsNeeded} of them`);
		expect(levelsText).toContain(
			`Star times say **estimated** until there are ${clearsNeeded} finished ranked runs`
		);
		expect(minWaveShare).toBe(0.5);
		expect(levelsText).toContain(
			`played in at least half of the waves, for up to **${paidPerDay} missions a day**`
		);
	});
});

test("the missions that are too short for rewards", () => {
	const { belowSec, xpShare } = MVM_SHORT_MISSION;
	expect(levelsText).toContain(
		`a 5-star time under **${belowSec / 60} minutes** is too short for rewards. It pays **${percent(xpShare)}** of the XP`
	);
});

describe("MvM record rewards", () => {
	const { map, passed, pr, stars, waves, weekly, wr } = MVM_RECORD_REWARDS;

	test("what each new best time and first star pays", () => {
		for (const line of [
			row(
				`New PR: your own best time beaten by ${percent(pr.minFaster)} or more`,
				`${missionShare(pr.xp)} XP`
			),
			row(
				"New WR: the best time of other players beaten",
				`${missionShare(wr.xp)} XP and an ${wr.chest} Chest`
			),
			row(
				"Players passed on the board",
				`${missionShare(passed.xp)} XP each, up to ${missionShare(passed.most)} XP`
			),
			row(
				"New best time of a wave",
				`${missionShare(waves.pr)} XP for your own, ${missionShare(waves.wr)} XP for everyone's, up to ${missionShare(waves.most)} XP a run`
			),
			row(
				"First time with 2, 3, 4 or 5 stars on a mission",
				`A ${stars[2]}, ${stars[3]}, ${stars[4]} or ${stars[5]} Chest`
			),
			row(
				`5 stars on every mission of a map with ${map.minMissions} or more missions that count`,
				`A ${map.chest} Chest`
			),
		]) {
			expect(levels).toContain(line);
		}
	});

	test("the daily limit, which a WR's chest is in and star chests are not", () => {
		expect(levelsText).toContain(
			`wave times pay in up to **${MVM_RATING.paidPerDay} missions a day** (UTC), the same ones that pay a rating bonus. After that a WR gives no chest either. Chests for stars`
		);
	});

	test("what a good place of the week pays", () => {
		const names = ["1st", "2nd and 3rd", "4th to 10th"];
		expect(weekly.places.map(({ to }) => to)).toEqual([1, 3, 10]);
		for (const [i, { chest, xp }] of weekly.places.entries()) {
			const a = chest === "Rare" ? "a" : "an";
			expect(levels).toContain(
				row(names[i] ?? "", `${missionShare(xp)} XP and ${a} ${chest} Chest`)
			);
		}
		expect(levelsText).toContain(
			`the best ${weekly.places.at(-1)?.to} places of each board with at least ${weekly.minPlayers} players`
		);
		expect(levelsText).toContain(`for your best ${weekly.most} boards`);
		const first = new Date(weekly.firstWeek).toLocaleDateString("en-GB", {
			day: "numeric",
			month: "long",
			timeZone: "UTC",
			year: "numeric",
		});
		expect(levelsText).toContain(`The first week that pays starts on ${first}`);
	});
});

describe("AFK in Mann vs. Machine", () => {
	test("the plugin cuts XP by the share the website judges by", () => {
		const plugin = read("titan-mvm/wave-afk-pure.sp");
		expect(Number(found(AFK_PERCENT, plugin))).toBe(MVM_AFK.share * 100);
	});

	test("the page says what an AFK player loses", () => {
		expect(MVM_AFK.share).toBe(0.5);
		expect(levels).toContain(
			"| You are AFK for more than half of a Mann vs. Machine wave | **No XP for that wave**"
		);
		expect(levels).toContain(
			"| You are AFK for more than half of a Mann vs. Machine mission | **No XP for the mission**"
		);
		expect(levels).toContain(
			"| You have no class in a whole Mann vs. Machine wave | **No XP for that wave**"
		);
	});
});

describe("ranked, unranked and invalid runs", () => {
	const times = read("titan-mvm/times-pure.sp");

	test("the page lists every reason the plugin gives", () => {
		for (const [reason, words] of [
			["a Cash Pack was used", "- a Cash Pack"],
			[
				"Fast mode, Chaos, a run modifier or new weapon stats were on",
				"- Fast mode, Chaos or run modifiers",
			],
			["it did not start at wave 1", "- a start later than wave 1"],
		] as const) {
			expect(times).toContain(`"${reason}"`);
			expect(boards).toContain(words);
		}
		expect(boards).toContain("- weapon stats that changed in the middle");
	});

	test("staff enter a command that ends a ranked run twice", () => {
		const again = Number(found(TIMES_AGAIN, times));
		expect(boards).toContain(`again within ${again} seconds`);
	});

	test("both pages link to each other", () => {
		expect(levels).toContain(
			"/docs/community/leaderboards#ranked-unranked-and-invalid-runs"
		);
		expect(boards).toContain("### Ranked, unranked and invalid runs");
		expect(boards).toContain("/docs/getting-started/levels#mvm-record-rewards");
		expect(levels).toContain("\n## MvM record rewards\n");
	});
});

/** A row of a loot table as the pages name it; `slot` 1 has the plain amounts. */
const rewardName = ({ kind, max = 0, min = 0, quality }: LootRow): string => {
	switch (kind) {
		case "credits":
			return `${usd(min)} to ${usd(max)}`;
		case "gems":
			return `${min} to ${max} gems`;
		case "card":
			return "The Legend's [trading card](/docs/economy/chests#trading-cards)";
		case "crate":
			return `${quality} chest`;
		default:
			return `${quality} item`;
	}
};

describe("what a Legend drops", () => {
	test("one reward for its robot, with the chance of each", () => {
		const odds = lootOdds(1, 0);
		for (const { chance, row: reward } of odds) {
			expect(legends).toContain(row(rewardName(reward), percent(chance)));
		}
		const top = lootOdds(1, luckOf(1, 1) * LIFE_LUCK).at(-1);
		expect(top?.row).toMatchObject({ kind: "crate", quality: "Legendary" });
		expect(legendsText).toContain(
			`For the first place a Legendary chest is ${percent(top?.chance ?? 0, 1)}.`
		);
		expect(legendsText).toContain(
			`Enough is **${LEGEND_LIFE_MIN_DAMAGE}** damage or **${percent(LEGEND_LIFE_MIN_SHARE)}** of the robot's health`
		);
		expect(legendsText).toContain(
			`You can get **${LEGEND_LIFE_DROPS_PER_DAY}** of these a day (UTC)`
		);
	});

	test("the loot of a fallen Legend, by place", () => {
		const text = flat(events);
		const places = ["#1", "#2 and #3", "#4 to #10"];
		expect(LEGEND_LOOT_PLACES.map(({ to }) => to)).toEqual([1, 3, 10]);
		for (const [i, place] of LEGEND_LOOT_PLACES.entries()) {
			const { crate, credits, itemAtLeast, rolls } = place;
			const a = itemAtLeast === "Epic" ? "an" : "a";
			const sure = itemAtLeast
				? `, one ${a} ${itemAtLeast} item or better`
				: "";
			expect(events).toContain(
				row(
					places[i] ?? "",
					usd(credits),
					crate,
					`${rolls} items or chests${sure}`
				)
			);
		}
		const rest = LEGEND_LOOT_REST;
		expect(events).toContain(
			row(
				"Everyone else",
				`${usd(rest.credits)}, plus ${usd(rest.creditsPerStep)} for every ${count(rest.damageStep)} damage, up to ${usd(rest.creditsMax)}`,
				"None",
				`${rest.rolls} reward`
			)
		);
		expect(text).toContain(
			`at least ${count(LEGEND_LOOT_MIN_DAMAGE)} damage to it`
		);
		expect(text).toContain(
			`The final blow pays ${usd(LEGEND_LOOT_FINAL_BLOW)} on top`
		);
		expect(text).toContain(
			`×${legendLootMultiplier(2)} for the second, up to ×${legendLootMultiplier(LEGEND_COUNT)} for the seventh`
		);
	});

	test("the chance of each random reward of a fallen Legend", () => {
		const columns = [
			{ currency: false, luck: luckOf(1, 100) },
			{ currency: false, luck: luckOf(10, 100) },
			{ currency: true, luck: luckOf(100, 100) },
		].map(({ currency, luck }) => {
			const table = defeatTable(1, currency);
			const total = table.reduce((sum, r) => sum + luckyWeight(r, luck), 0);
			return new Map(
				table.map((r) => [
					rewardName(r),
					percent(luckyWeight(r, luck) / total, 0),
				])
			);
		});
		for (const name of columns[2]?.keys() ?? []) {
			expect(events).toContain(
				row(name, ...columns.map((column) => column.get(name) ?? "Never"))
			);
		}
	});
});

describe("Legend Eggs, hunts and weapons", () => {
	const plugin = [
		"titan-legends.sp",
		...["egg", "egg-pure", "neutral", "raids", "weapon-pure"].map(
			(part) => `titan-legends/${part}.sp`
		),
	]
		.map(read)
		.join("\n");
	const convar = (name: string) =>
		found(
			new RegExp(`CreateConVar\\("titan_legends_${name}", "([^"]+)"`, "u"),
			plugin
		);
	const define = (name: string) =>
		Number(found(new RegExp(`^#define ${name}\\s+([\\d.]+)`, "mu"), plugin));

	test("no server config in the repo changes the numbers on the page", () => {
		const files = [...new Glob("**/*.cfg").scanSync(GAME)];
		expect(files.length).toBeGreaterThan(0);
		const changed = files.filter((file) =>
			QUOTED_SETTINGS.test(readFileSync(join(GAME, file), "utf8"))
		);
		expect(changed).toEqual([]);
	});

	test("one egg for each Legend", () => {
		expect(LEGEND_EGG_ITEMS).toHaveLength(LEGEND_COUNT);
		expect(legendsText).toContain("There are seven eggs");
		for (const numeral of [LEGEND_NUMERALS[0], LEGEND_NUMERALS.at(-1)]) {
			const name = `Legend Egg ${numeral}`;
			expect(LEGEND_EGG_ITEMS.map((item) => item.name)).toContain(name);
			expect(legendsText).toContain(`**${name}**`);
		}
		expect(LEGEND_EGG_ITEMS.some(givesRandomItem)).toBe(false);
		expect(legendsText).toContain("sells all seven eggs for credits");
	});

	test("where and how often an egg hatches", () => {
		expect(legendsText).toContain(
			`At most **${convar("max_active")}** Legends are out`
		);
		expect(legendsText).toContain(
			`you wait **${Number(convar("egg_cooldown")) / 60} minutes** for your next one`
		);
		expect(convar("normal_modes")).toBe(
			"x1000 class-wars randomizer halloween winter"
		);
		expect(legendsText).toContain(
			"| x1000, Class Wars, Randomizer, Halloween and winter servers |"
		);
	});

	test("an egg gives no loot and no saved weapon, but counts for its contract", () => {
		const body = (name: string) =>
			found(
				new RegExp(`^bool ${name}\\(int origin\\)\\n\\{([^}]+)\\}`, "mu"),
				plugin
			);
		expect(body("Legends_OriginReportsLoot")).not.toContain("ORIGIN_EGG");
		expect(body("Legends_OriginReportsPool")).not.toContain("ORIGIN_EGG");
		expect(body("Legends_OriginCountsContract")).toContain("ORIGIN_EGG");
		expect(read("titan-legends/weapon-drop.sp")).toContain(
			"item.keptBy = real ? 0 : TITAN_FOUND_NEVER_KEPT;"
		);
		expect(legends).toContain(
			row("Random rewards", "None", "[Yes](#what-its-robot-drops)")
		);
	});

	test("the weapon lies there for a while and rolls the tiers of a normal robot", () => {
		expect(legendsText).toContain(
			`it disappears after **${define("LEGEND_WEAPON_LIFETIME")} seconds**`
		);
		expect(read("titan-legends/weapon-drop.sp")).toContain(
			"item.tier = TitanFound_RollTier();"
		);
	});

	test("when a Legend of the hunt comes", () => {
		expect(legendsText).toContain(
			`with **${convar("normal_min_humans")}** players or more, one comes about every **${Number(convar("normal_interval")) / 60} minutes**`
		);
		expect(define("RAIDS_LEGEND_INTERVAL")).toBe(60);
		expect(legendsText).toContain("the next one comes a minute after");
		expect(flat(events)).toContain(
			`comes a minute after the last one left (with ${define("RAIDS_MIN_HUMANS")} players or more)`
		);
	});

	test("hits, heals and tiers", () => {
		expect(legendsText).toContain(`up to **${LEGEND_MAX_HIT}** each`);
		expect(legendsText).toContain(
			`It heals **${percent(LEGEND_HEAL_SHARE)}** of its bar`
		);
		for (const { label, minDamage, xp } of LEGEND_TIERS) {
			expect(legends).toContain(row(label, count(minDamage), count(xp)));
		}
	});

	test("the titles", () => {
		const titles = readFileSync(
			join(import.meta.dir, "services/legends/titles.ts"),
			"utf8"
		);
		for (const name of ["Legend Slayer", "Legend of Titan"]) {
			expect(titles).toContain(`text: "${name}"`);
			expect(legends).toContain(`Title **${name}**`);
		}
		expect(LEGEND_TIERS[0]?.label).toBe("Bronze");
	});
});
