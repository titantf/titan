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
			[...MOMENT_KINDS, "guild_founded" as const].sort()
		);
		expect(switchedOff({ privateInventory: true })).toEqual(["rare_drop"]);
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
		await shareCoinflipWin(user, { number: 1, valueCents: 4999 }, {});
		await shareCoinflipWin(user, { number: 2, valueCents: 5000 }, {});
		await shareCoinflipWin(user, { number: 3, valueCents: 7050 }, {});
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
			number: 3,
			valueCents: 12_050,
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
			"On the way up again after Rebirth 2.",
			"/leaderboards",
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
		expect(
			read("coinflip_win", { number: 7, valueCents: 18_240, wins: 1 })
		).toEqual([
			"Ana won a $182.40 coinflip",
			"Coinflip #7.",
			"/casino/coinflips/7",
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
			"/casino/jackpot/history#round-1207",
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
	});

	test("a damaged payload still reads as a sentence", () => {
		for (const kind of MOMENT_KINDS) {
			const [headline] = read(kind, null);
			expect(headline).toStartWith("Ana ");
			expect(headline).not.toContain("undefined");
		}
	});
});
