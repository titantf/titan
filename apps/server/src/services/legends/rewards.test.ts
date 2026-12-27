// Rewards of Defeat the 7 Legends (#775): when a legend falls, its banner
// goes to everyone who hit it with one notification each, and the "Legend
// Slayer" title to everyone with a contributor tier; once all fall, the crest
// and "Legend of Titan" to everyone who hit each one. A repeat pays and tells
// nobody twice.
//
// Run: bun test src/services/legends/rewards.test.ts
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	LEGEND_CREST_BANNER_ID,
	legendBannerId,
} from "@hype/contracts/flair-legends";
import {
	FlairUnlockModel,
	LegendBossModel,
	LegendDamageModel,
	LegendHuntModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	TitleGrantModel,
} from "@hype/db";

import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { grantLegendFlair, payBossBanners, settleLegends } from "./rewards";
import {
	grantLegendTitle,
	LEGEND_OF_TITAN_TITLE,
	LEGEND_SLAYER_TITLE,
} from "./titles";

setDefaultTimeout(30_000);

const DAY = 86_400_000;

beforeAll(async () => {
	await setupGameTests([
		"FlairUnlock",
		"InventoryItem",
		"LegendBoss",
		"LegendDamage",
		"LegendHunt",
		"StoreItem",
		"TitleGrant",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

async function player(n: number) {
	const userId = new mongoose.Types.ObjectId();
	const steamId = `7656119800000200${n}`;
	await ProfileModel.create({ name: `hitter-${n}`, steamId, userId });
	return { steamId, userId };
}

async function fallenBoss() {
	const now = Date.now();
	const hunt = await LegendHuntModel.create({
		endsAt: new Date(now + 10 * DAY),
		launchAt: new Date(now - 2 * DAY),
		season: 1,
	});
	const boss = await LegendBossModel.create({
		beatenAt: new Date(now),
		className: "medic",
		damage: 1_000_000,
		hunt: hunt._id,
		maxHealth: 1_000_000,
		name: "Jun",
		robotHealth: 20_000,
		season: 1,
		slot: 1,
		steamId: "76561198000000101",
		team: "red",
		wakesAt: new Date(now - DAY),
	});
	return boss._id;
}

describe("rewards of a fallen legend", () => {
	test("banner with a notice to every hitter, title to tiers, each once", async () => {
		const bossId = await fallenBoss();
		const gold = await player(1);
		const tiny = await player(2);
		await LegendDamageModel.insertMany([
			{ bossId, damage: 60_000, ...gold },
			{ bossId, damage: 10, ...tiny },
		]);

		// The only legend of the hunt: its fall is all seven, so the crest too.
		expect(await payBossBanners(bossId)).toEqual({ crest: 2, paid: 2 });
		expect(await payBossBanners(bossId)).toEqual({ crest: 0, paid: 0 });

		const banner = legendBannerId(1);
		expect(await FlairUnlockModel.countDocuments({ itemId: banner })).toBe(2);
		expect(
			await NotificationModel.countDocuments({ type: "legends.banner" })
		).toBe(4);
		expect(
			await TitleGrantModel.countDocuments({ key: LEGEND_OF_TITAN_TITLE.key })
		).toBe(2);
		const grants = await TitleGrantModel.find({
			key: LEGEND_SLAYER_TITLE.key,
		}).lean();
		expect(grants.map((g) => String(g.userId))).toEqual([String(gold.userId)]);
		expect(
			await NotificationModel.countDocuments({
				recipientId: gold.userId,
				type: "title.granted",
			})
		).toBe(2);

		// A retried payout (the settle job after a crash) tells nobody again.
		const userOf = new Map([
			[gold.steamId, gold.userId],
			[tiny.steamId, tiny.userId],
		]);
		await grantLegendFlair(banner, [gold.steamId, tiny.steamId], new Date(), {
			message: "again",
			title: "again",
			userOf,
		});
		expect(await grantLegendTitle(LEGEND_SLAYER_TITLE, [gold.userId])).toBe(0);
		expect(
			await NotificationModel.countDocuments({ type: "legends.banner" })
		).toBe(4);
		expect(
			await TitleGrantModel.countDocuments({ key: LEGEND_SLAYER_TITLE.key })
		).toBe(1);
	});

	test("a crest cut off after the last banners is paid by the settle job, once (#2306)", async () => {
		const bossId = await fallenBoss();
		const players = [await player(1), await player(2)];
		await LegendDamageModel.insertMany(
			players.map((p) => ({ bossId, damage: 10, ...p }))
		);
		// The payout stopped here: the boss is marked, the crest never went out.
		await LegendBossModel.updateOne(
			{ _id: bossId },
			{ $set: { bannersPaidAt: new Date() } }
		);
		const given = async () => ({
			crests: await FlairUnlockModel.countDocuments({
				itemId: LEGEND_CREST_BANNER_ID,
			}),
			notices: await NotificationModel.countDocuments({
				type: "legends.banner",
			}),
			titles: await TitleGrantModel.countDocuments({
				key: LEGEND_OF_TITAN_TITLE.key,
			}),
		});

		// Of two at the same moment one may give up; the next run is the retry.
		await Promise.allSettled([settleLegends(), settleLegends()]);
		await settleLegends();
		expect(await given()).toEqual({ crests: 2, notices: 2, titles: 2 });
		expect(await settleLegends()).toEqual({ bosses: 0, crests: 0, settled: 0 });
		expect(await given()).toEqual({ crests: 2, notices: 2, titles: 2 });
	});

	test("no crest while a legend still stands", async () => {
		const bossId = await fallenBoss();
		await LegendDamageModel.create({
			bossId,
			damage: 10,
			...(await player(1)),
		});
		await LegendBossModel.updateOne(
			{ _id: bossId },
			{ $set: { beatenAt: null } }
		);
		expect(await settleLegends()).toEqual({ bosses: 0, crests: 0, settled: 0 });
		expect(await FlairUnlockModel.countDocuments({})).toBe(0);
	});
});
