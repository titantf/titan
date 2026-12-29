// A player's big moments in the feed (issue #755): who may be posted about,
// how small events join one post, what a turned off switch takes down and the
// headline each kind reads as. The events that call these are tested in
// ./moment-sources.test.ts.
import { beforeEach, describe, expect, test } from "bun:test";

import {
	FEED_SETTING_KEYS,
	FEED_SWITCH,
	MOMENT_KINDS,
	type MomentKind,
} from "@hype/contracts/feed-settings";
import { DELETED, type mongoose, PostModel, ProfileModel } from "@hype/db";

import { makeUser, setupTestDb } from "../commerce/test-helpers";
import {
	assertMayChange,
	playerSettingsView,
	savePlayerSettings,
} from "../core/player-settings";
import {
	COUNTER_GOALS,
	levelMilestone,
	shareAchievements,
	shareCoinflipWin,
	shareLevelUp,
	shareRebirth,
	shareTitle,
} from "./moment-events";
import { MERGE_MS, sharesMoment, switchedOff } from "./moment-posts";
import { describeSystemPost } from "./system-post-describe";

type Oid = mongoose.Types.ObjectId;

setupTestDb("moments");
beforeEach(async () => {
	await PostModel.deleteMany({});
});

const REBORN = { boost: 1.5, chests: 1, from: 0, to: 1 };

const visible = (authorId: Oid) =>
	PostModel.find({ authorId, deleted: DELETED.visible })
		.sort({ createdAt: 1 })
		.lean();

const read = (kind: MomentKind, payload: unknown) => {
	const text = describeSystemPost(kind, payload, {
		actorName: "Ana",
		postId: "1",
	});
	return [text?.title, text?.subtitle, text?.href];
};

describe("who is posted about", () => {
	test("everyone until they turn a kind off", () => {
		for (const kind of MOMENT_KINDS) {
			expect(sharesMoment({}, kind)).toBe(true);
			expect(
				sharesMoment({ settings: { [FEED_SWITCH[kind]]: false } }, kind)
			).toBe(false);
		}
		expect(new Set(Object.values(FEED_SWITCH)).size).toBe(
			FEED_SETTING_KEYS.length
		);
	});

	test("a private profile posts nothing, a private inventory no finds", async () => {
		expect(switchedOff({ privateProfile: true }).sort()).toEqual(
			[
				...MOMENT_KINDS,
				"guild_founded" as const,
				"marriage" as const,
				"plus_donation" as const,
			].sort()
		);
		expect(switchedOff({ privateInventory: true }).sort()).toEqual([
			"bounty_head",
			"card_set_done",
			"collection_done",
			"item_crafted",
			"medal_earned",
			"rare_drop",
			"santa_opened",
			"trade_posted",
			"trade_sold",
			"unusual_drop",
			"weapon_kept",
		]);
		expect(switchedOff({ feedRebirths: true })).toEqual([]);
		const hidden = await makeUser({}, { settings: { privateProfile: true } });
		await shareRebirth(hidden, REBORN, {});
		const off = await makeUser({}, { settings: { feedRebirths: false } });
		await shareRebirth(off, REBORN, {});
		expect(await PostModel.countDocuments({})).toBe(0);
	});

	test("a switch is saved, and turning it off takes the posts down", async () => {
		const user = await makeUser();
		const other = await makeUser();
		await shareRebirth(user, REBORN, {});
		await shareRebirth(other, REBORN, {});
		await shareLevelUp(user, { from: 9, rebirths: 0, to: 10 }, {});
		const profile = await ProfileModel.findOne({ userId: user }).lean();
		if (!profile) {
			throw new Error("no profile");
		}
		const patch = { feedRebirths: false };
		const viewer = { plus: false, role: "user" };
		assertMayChange(patch, viewer);
		const saved = await savePlayerSettings(profile._id, patch);
		expect(playerSettingsView(saved ?? {}, viewer).values.feedRebirths).toBe(
			false
		);
		expect((await visible(user)).map(({ kind }) => kind)).toEqual(["level_up"]);
		expect(await visible(other)).toHaveLength(1);
		await shareRebirth(user, { ...REBORN, from: 1, to: 2 }, {});
		expect(await visible(user)).toHaveLength(1);
	});
});

describe("small events join one post", () => {
	test("the same kind by the same player, for a while", async () => {
		const user = await makeUser();
		await shareRebirth(user, REBORN, {});
		await shareRebirth(user, { boost: 2.5, chests: 2, from: 1, to: 3 }, {});
		const [post, ...rest] = await visible(user);
		expect(rest).toEqual([]);
		expect(post?.payload).toEqual({ boost: 2.5, chests: 3, from: 0, to: 3 });

		const later = new Date(Date.now() + MERGE_MS.rebirth + 60_000);
		await shareRebirth(
			user,
			{ boost: 3, chests: 1, from: 3, to: 4 },
			{ now: later }
		);
		expect(await visible(user)).toHaveLength(2);
	});

	test("titles, achievements and wins add up", async () => {
		const user = await makeUser();
		await shareTitle(user, "gift-giver", 14, {});
		await shareTitle(user, "fast-learner", 9000, {});
		const [first, second] = COUNTER_GOALS.filter(
			({ stat }) => stat === "kills"
		);
		if (!(first && second)) {
			throw new Error("no kill goals");
		}
		await shareAchievements(user, { kills: first.goal }, { kills: 1 }, {});
		// Past the goal already: nothing new.
		await shareAchievements(user, { kills: first.goal + 1 }, { kills: 1 }, {});
		await shareAchievements(user, { kills: second.goal }, { kills: 1 }, {});
		await shareCoinflipWin(user, { coins: 999, number: 1 }, {});
		await shareCoinflipWin(user, { coins: 1000, number: 2 }, {});
		await shareCoinflipWin(user, { coins: 1410, number: 3 }, {});
		const posts = new Map(
			(await visible(user)).map(({ kind, payload }) => [kind, payload])
		);
		expect(posts.size).toBe(3);
		expect(posts.get("title_won")).toMatchObject({
			titles: [{ id: "gift-giver" }, { id: "fast-learner" }],
		});
		const { goals } = posts.get("achievement") as {
			goals: { goal: number }[];
		};
		expect(goals[0]?.goal).toBe(first.goal);
		expect(goals.at(-1)?.goal).toBe(second.goal);
		expect(posts.get("coinflip_win")).toEqual({
			coins: 2410,
			number: 3,
			wins: 2,
		});
	});
});

describe("level milestones", () => {
	test("level 10, 25 and every 25 after, once each", () => {
		expect(levelMilestone(8, 9)).toBeNull();
		expect(levelMilestone(9, 10)).toBe(10);
		expect(levelMilestone(10, 11)).toBeNull();
		expect(levelMilestone(24, 25)).toBe(25);
		expect(levelMilestone(25, 26)).toBeNull();
		expect(levelMilestone(40, 130)).toBe(125);
	});
});

describe("headlines", () => {
	test("each kind says what happened", () => {
		expect(read("rebirth", REBORN)).toEqual([
			"Ana was reborn",
			"Now Rebirth 1, earning 1.5x career XP.",
			"/rebirth",
		]);
		expect(read("rebirth", { ...REBORN, to: 3 })[0]).toBe(
			"Ana was reborn 3 times"
		);
		expect(read("level_up", { level: 25, rebirths: 2 })).toEqual([
			"Ana reached level 25",
			"",
			"/leaderboards/career",
		]);
		expect(
			read("battlepass_done", { level: 50, name: "Smissmas", slug: "smissmas" })
		).toEqual([
			"Ana finished the Smissmas battle pass",
			"All 50 levels done.",
			"/battlepass/smissmas",
		]);
		const goals = [{ goal: 1000, item: "Caution", stat: "kills" }];
		expect(read("achievement", { goals })).toEqual([
			"Ana reached 1,000 kills",
			"Unlocks Caution.",
			"/settings/customization",
		]);
		const guild = { name: "Tank Busters", tag: "TANK" };
		expect(read("guild_joined", guild)).toEqual([
			"Ana joined a guild",
			"[TANK] Tank Busters",
			"/guilds/TANK",
		]);
		expect(read("guild_owner", guild)[0]).toBe("Ana now leads a guild");
		expect(read("coinflip_win", { coins: 1800, number: 7, wins: 1 })).toEqual([
			"Ana won 1,800 Lucky Coins in a coinflip",
			"Coinflip #7.",
			"/arcade/coinflips/7",
		]);
		expect(
			read("jackpot_win", { chance: 8, coins: 6400, round: 9, wins: 1 })[0]
		).toBe("Ana won the jackpot of 6,400 Lucky Coins");
		// Wins from before Lucky Coins keep their dollars.
		expect(
			read("coinflip_win", { number: 7, valueCents: 18_240, wins: 1 })
		).toEqual([
			"Ana won a $182.40 coinflip",
			"Coinflip #7.",
			"/arcade/coinflips/7",
		]);
		expect(
			read("jackpot_win", {
				chance: 8.314,
				round: 1207,
				valueCents: 64_000,
				wins: 1,
			})
		).toEqual([
			"Ana won the $640 jackpot",
			"Round #1,207. The chance to win was 8.31%.",
			"/arcade/jackpot/history#round-1207",
		]);
	});

	test("one title or find is named, several are listed", () => {
		const giver = { id: "gift-giver", name: "Gift Giver", value: 14 };
		const learner = { id: "fast-learner", name: "Fast Learner", value: 9000 };
		expect(read("title_won", { titles: [giver] })).toEqual([
			"Ana won the title Gift Giver",
			"Gifted 14 players.",
			"/titles",
		]);
		expect(read("title_won", { titles: [giver, learner] })).toEqual([
			"Ana won 2 titles",
			"Gift Giver and Fast Learner.",
			"/titles",
		]);
		const item = (name: string) => ({ name, quality: "Legendary" });
		expect(
			read("rare_drop", { how: "unbox", items: [item("Pan")], total: 1 })
		).toEqual(["Ana unboxed Pan", "Legendary quality.", "/drops"]);
		const items = ["A", "B", "C", "D", "E"].map(item);
		expect(read("rare_drop", { how: "drop", items, total: 7 })).toEqual([
			"Ana found 7 rare items",
			"A, B, C, D and 3 more.",
			"/drops",
		]);
		const coded = item("U#f88759m#f58170a");
		expect(
			read("rare_drop", { how: "unbox", items: [coded, coded], total: 3 })[1]
		).toBe("2x Uma and 1 more.");
	});

	test("Unusuals and kept weapons name the effect and where it came from", () => {
		const hat = { effect: "Burning Flames", name: "The Team Captain" };
		expect(
			read("unusual_drop", { how: "unbox", items: [hat], total: 1 })
		).toEqual([
			"Ana unboxed an Unusual Team Captain",
			"Effect: Burning Flames.",
			"/drops",
		]);
		expect(
			read("unusual_drop", { how: "drop", items: [hat, hat], total: 2 })
		).toEqual([
			"Ana found 2 Unusual items",
			"2x The Team Captain (Burning Flames).",
			"/drops",
		]);
		const beams = { ...hat, effect: "Sunbeams" };
		expect(
			read("unusual_drop", { how: "drop", items: [hat, beams], total: 3 })[1]
		).toBe(
			"The Team Captain (Burning Flames), The Team Captain (Sunbeams) and 1 more."
		);
		const minigun = { name: "Giant Heavy's Minigun", source: "giant" };
		expect(read("weapon_kept", { items: [minigun], total: 1 })).toEqual([
			"Ana kept Giant Heavy's Minigun",
			"Taken from a giant robot.",
			"/drops",
		]);
	});

	test("a season place, and a purchase without its price", () => {
		expect(
			read("season_place", { name: "Season 4", rank: 2, season: 4 })
		).toEqual([
			"Ana finished #2 in Season 4",
			"",
			"/leaderboards/seasons?season=4",
		]);
		expect(read("big_purchase", { count: 1, what: "giftcard" })).toEqual([
			"Ana bought a gift card",
			"Thank you for supporting Titan!",
			"/shop",
		]);
	});

	test("small events name one thing with its page, or count several", () => {
		const one = { count: 1, things: [{ id: "a1", name: "Hello" }], total: 1 };
		expect(read("thread_new", one)).toEqual([
			"Ana started a forum thread",
			"Hello.",
			"/forum/thread/a1",
		]);
		const two = {
			count: 2,
			things: [
				{ id: "a1", name: "Hello" },
				{ id: "a2", name: "Bye" },
			],
			total: 2,
		};
		expect(read("thread_new", two)).toEqual([
			"Ana started 2 forum threads",
			"Hello and Bye.",
			"/forum",
		]);
		const named = (name: string) =>
			read("thread_new", { count: 1, things: [{ id: "a1", name }], total: 1 });
		expect(named("Welcome to titan.tf!")[1]).toBe("Welcome to titan.tf!");
		expect(named("Who plays tonight?")[1]).toBe("Who plays tonight?");
		expect(read("vote_accepted", one)[2]).toBe("/forum/votes/a1");
		expect(read("trade_sold", one)[2]).toBe("/market/posts/a1");
	});

	test("missions, milestones and events link to their own page", () => {
		const thing = (id: string, name: string) => ({
			count: 1,
			things: [{ id, name }],
			total: 1,
		});
		expect(
			read("mission_done", thing("mvm_decoy_expert1", "Disk Deletion"))
		).toEqual([
			"Ana finished Disk Deletion for the first time",
			"",
			"/missions/mvm_decoy_expert1",
		]);
		const own = { id: "mvm_hellburg_nor", map: "mvm_hellburg_b2" };
		expect(
			read("mission_done", {
				count: 1,
				things: [{ ...own, name: "Default" }],
				total: 1,
			})[0]
		).toBe("Ana finished Hellburg for the first time");
		const expert = { id: "mvm_decoy_expert1", map: "mvm_decoy" };
		expect(
			read("mission_done", {
				count: 1,
				things: [{ ...expert, name: "Expert" }],
				total: 1,
			})[0]
		).toBe("Ana finished Expert (Decoy) for the first time");
		expect(read("bounty_head", thing("a1", "Bo"))[0]).toBe(
			"Ana collected the bounty on Bo"
		);
		expect(read("card_set_done", thing("set-1", "The Nine"))).toEqual([
			"Ana finished a card set",
			"The Nine.",
			"/inventory/cards",
		]);
		expect(read("medal_earned", thing("donor-1", "Donor I"))).toEqual([
			"Ana earned a medal",
			"Donor I.",
			"/inventory/medals",
		]);
		expect(
			read("medal_earned", {
				count: 1,
				things: [{ name: "Season Top 10" }, { name: "Silver Top 10" }],
				total: 2,
			}).slice(0, 2)
		).toEqual(["Ana earned 2 medals", "Season Top 10 and Silver Top 10."]);
		expect(read("screenshot_shared", thing("a1b2", "Sunset"))).toEqual([
			"Ana has a new screenshot on the wall",
			"Sunset.",
			"/weare?photo=a1b2",
		]);
		expect(read("playtime", { hours: 1500 })).toEqual([
			"Ana has played for 1,500 hours",
			"",
			"/leaderboards/playtime",
		]);
		expect(read("climb_best", { floor: 42 })[0]).toBe(
			"Ana reached floor 42 of the Climb"
		);
		expect(read("community_place", { rank: 2, week: 12 })).toEqual([
			"Ana finished #2 in the community goal",
			"Week 12.",
			"/contracts/community",
		]);
		expect(read("reputation", { count: 25, steamId: "7" })).toEqual([
			"Ana has 25 good trade ratings",
			"Rated by the players they traded with.",
			"/u/7",
		]);
		expect(
			read("anniversary", { partnerName: "Bo", partnerSteamId: "7", years: 1 })
		).toEqual([
			"Ana and Bo have been married for 1 year",
			"Happy anniversary!",
			"/leaderboards/couples",
		]);
		expect(read("advent_done", { year: 2026 })[0]).toBe(
			"Ana finished the 2026 advent calendar"
		);
	});

	test("a damaged payload still reads as a sentence", () => {
		for (const kind of MOMENT_KINDS) {
			const [headline] = read(kind, null);
			expect(headline).toStartWith("Ana ");
			expect(headline).not.toContain("undefined");
		}
	});
});
