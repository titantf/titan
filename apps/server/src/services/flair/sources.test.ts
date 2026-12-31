// Flair sources: shop items are bought with credits (once, safe to retry,
// nothing written on a refusal); earned items are given once the player meets
// the goal (battle pass level in a running pass, lifetime numbers, contracts
// finished) and never before. Play time gives nothing any more (#438).
import { describe, expect, test } from "bun:test";
import {
	BattlepassProgressModel,
	CampaignModel,
	ContractModel,
	ContractRunModel,
	FlairUnlockModel,
	LedgerEntryModel,
	mongoose,
	ProfileModel,
	ServerPlaytimeModel,
} from "@hype/db";
import { InsufficientFunds } from "@hype/db/lib/wallet";

import {
	ledgerOf,
	makeUser,
	profileOf,
	race,
	setupTestDb,
} from "../commerce/test-helpers";
import { buyFlair } from "./buy";
import { EARNED_FLAIR, flairProgress, meetsGoal } from "./earn";
import { equipFlair, getMyFlair } from "./flair";

setupTestDb("flair_sources");

const NOW = new Date(Date.UTC(2026, 10, 30, 12));
const HOUR = 3600;

async function player(credits = 0) {
	const userId = await makeUser({ credits });
	const steamId = (await profileOf(userId))?.steamId ?? "";
	return { steamId, userId };
}

/** Past the 1,000 kills of the Caution backdrop. */
async function playerWithKills() {
	const p = await player();
	await ProfileModel.updateOne(
		{ steamId: p.steamId },
		{ $set: { "stats.kills": 1200 } }
	);
	return p;
}

const ownedIds = async (steamId: string) =>
	(
		await FlairUnlockModel.find({ steamId }, { itemId: 1 }).lean<
			{ itemId: string }[]
		>()
	)
		.map((r) => r.itemId)
		.sort();

const creditsOf = async (steamId: string) =>
	(
		await ProfileModel.findOne({ steamId }, { credits: 1 }).lean<{
			credits: number;
		}>()
	)?.credits;

describe("buy", () => {
	test("spends the shop price and owns the item, once", async () => {
		const { steamId } = await player(10_000);
		const first = await buyFlair(steamId, "hat-party", "req-0000001");
		expect(first).toEqual({
			credits: 7000,
			itemId: "hat-party",
			priceCents: 3000,
			replayed: false,
		});
		expect(await ownedIds(steamId)).toEqual(["hat-party"]);
		// The same request again answers the first purchase, charges nothing.
		expect(await buyFlair(steamId, "hat-party", "req-0000001")).toEqual({
			credits: 7000,
			itemId: "hat-party",
			priceCents: 3000,
			replayed: true,
		});
		// A new request for an owned item is refused.
		await expect(
			buyFlair(steamId, "hat-party", "req-0000002")
		).rejects.toMatchObject({ code: "FLAIR_ALREADY_OWNED", status: 409 });
		expect(await creditsOf(steamId)).toBe(7000);
		const ledger = await LedgerEntryModel.countDocuments({
			reason: "flair.buy:hat-party",
		});
		expect(ledger).toBe(1);
	});

	test("refuses earned, season and unknown items, writing nothing", async () => {
		const { steamId } = await player(1_000_000);
		for (const id of ["hat-crown", "hat-santa-2026", "name-glow"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one refusal at a time
			await expect(buyFlair(steamId, id, `req-${id}`)).rejects.toMatchObject({
				code: "FLAIR_NOT_FOR_SALE",
				status: 400,
			});
		}
		await expect(buyFlair(steamId, "nope", "req-nope0")).rejects.toMatchObject({
			code: "FLAIR_NOT_FOUND",
			status: 404,
		});
		expect(await ownedIds(steamId)).toEqual([]);
		expect(await creditsOf(steamId)).toBe(1_000_000);
	});

	test("not enough credits: refused, nothing spent or owned", async () => {
		const { steamId } = await player(2999);
		await expect(
			buyFlair(steamId, "hat-party", "req-poor001")
		).rejects.toBeInstanceOf(InsufficientFunds);
		expect(await ownedIds(steamId)).toEqual([]);
		expect(await creditsOf(steamId)).toBe(2999);
	});

	test("ten buys at once, each with its own key, charge once", async () => {
		const { steamId, userId } = await player(10_000);
		const { failed, ok } = await race(10, (i) =>
			buyFlair(steamId, "hat-party", `req-race-${i}`)
		);
		expect(ok.length).toBe(1);
		expect(failed.length).toBe(9);
		for (const reason of failed) {
			expect(reason).toMatchObject({ code: "FLAIR_ALREADY_OWNED" });
		}
		expect(await creditsOf(steamId)).toBe(7000);
		expect(await ownedIds(steamId)).toEqual(["hat-party"]);
		expect(await ledgerOf(userId, "flair.buy:hat-party")).toHaveLength(1);
	});

	test("a bought item can be worn", async () => {
		const { steamId } = await player(6000);
		await buyFlair(steamId, "frame-ring", "req-ring001");
		expect(await equipFlair(steamId, "frame", "frame-ring")).toEqual({
			equipped: { frame: "frame-ring" },
		});
	});
});

describe("earned", () => {
	test("a new player meets no goal and is given nothing", async () => {
		const { steamId } = await player();
		const progress = await flairProgress(steamId, NOW);
		expect(EARNED_FLAIR.some((i) => meetsGoal(i.source, progress))).toBe(false);
		await getMyFlair(steamId, NOW);
		expect(await ownedIds(steamId)).toEqual([]);
		await expect(
			equipFlair(steamId, "hat", "hat-sprout", NOW)
		).rejects.toMatchObject({ code: "FLAIR_NOT_OWNED" });
	});

	test("play time gives nothing: what it gave is in the Shop (#438)", async () => {
		const { steamId, userId } = await player(3000);
		await ServerPlaytimeModel.create({ steamId, total: 2000 * HOUR, userId });
		const mine = await getMyFlair(steamId, NOW);
		expect(mine.progress.playtimeHours).toBe(2000);
		expect(mine.owned).toEqual([]);
		expect((await buyFlair(steamId, "hat-sprout", "req-sprout1")).credits).toBe(
			0
		);
		expect((await getMyFlair(steamId, NOW)).owned).toEqual(["hat-sprout"]);
	});

	test("lifetime numbers give achievement items, also straight from equip", async () => {
		const { steamId } = await player();
		await ProfileModel.updateOne(
			{ steamId },
			{ $set: { "stats.kills": 1200 } }
		);
		// Equip gives the item without opening the flair first.
		expect(
			await equipFlair(steamId, "backdrop", "backdrop-caution", NOW)
		).toEqual({ equipped: { backdrop: "backdrop-caution" } });
		await expect(
			equipFlair(steamId, "backdrop", "backdrop-rivals", NOW)
		).rejects.toMatchObject({ code: "FLAIR_NOT_OWNED" });
	});

	test("finished contracts count, open ones do not", async () => {
		const { steamId, userId } = await player();
		const contractId = new mongoose.Types.ObjectId();
		await ContractRunModel.create([
			{ contractId, status: "active", userId },
			{ contractId, status: "abandoned", userId },
		]);
		expect((await getMyFlair(steamId, NOW)).owned).not.toContain("name-glow");
		await ContractRunModel.create({ contractId, status: "rewarded", userId });
		const mine = await getMyFlair(steamId, NOW);
		expect(mine.progress.contracts).toBe(1);
		expect(mine.owned).toContain("name-glow");
		expect(mine.owned).not.toContain("hat-pith-helmet");
	});

	test("a finished workshop contract gives no flair", async () => {
		const { steamId, userId } = await player();
		const workshop = await ContractModel.create({
			enabled: false,
			kind: "player",
			name: "Workshop",
		});
		await ContractRunModel.create({
			contractId: workshop._id,
			status: "rewarded",
			userId,
		});
		const mine = await getMyFlair(steamId, NOW);
		expect(mine.progress.contracts).toBe(0);
		expect(mine.owned).not.toContain("name-glow");
	});

	test("battle pass levels count only in a pass that is running", async () => {
		const { steamId, userId } = await player();
		const [ended, running] = await CampaignModel.create([
			{
				endsAt: new Date(Date.UTC(2026, 5, 1)),
				name: "Old pass",
				slug: "old-pass-flair",
				startsAt: new Date(Date.UTC(2026, 3, 1)),
			},
			{
				endsAt: new Date(Date.UTC(2027, 0, 1)),
				name: "Running pass",
				slug: "running-pass-flair",
				startsAt: new Date(Date.UTC(2026, 10, 1)),
			},
		]);
		await BattlepassProgressModel.create({
			campaignId: ended?._id,
			level: 50,
			userId,
		});
		expect((await getMyFlair(steamId, NOW)).progress.battlepassLevel).toBe(0);
		expect(await ownedIds(steamId)).toEqual([]);
		await BattlepassProgressModel.create({
			campaignId: running?._id,
			level: 6,
			userId,
		});
		const mine = await getMyFlair(steamId, NOW);
		expect(mine.progress.battlepassLevel).toBe(6);
		expect(await ownedIds(steamId)).toEqual(["hat-hard-hat", "name-shine"]);
	});

	test("a level reached in a season's pass gives its looks after the season too (#3963)", async () => {
		const { steamId, userId } = await player();
		const [season] = await CampaignModel.create([
			{
				endsAt: new Date(Date.UTC(2026, 9, 31)),
				name: "Season pass that ended",
				seasonNumber: 7,
				slug: "season-pass-ended-flair",
				startsAt: new Date(Date.UTC(2026, 7, 1)),
			},
			{
				endsAt: new Date(Date.UTC(2027, 5, 1)),
				name: "Season pass to come",
				seasonNumber: 8,
				slug: "season-pass-to-come-flair",
				startsAt: new Date(Date.UTC(2027, 2, 1)),
			},
		]);
		await BattlepassProgressModel.create({
			campaignId: season?._id,
			level: 6,
			userId,
		});
		// The level shown is the running pass, and none runs for this player.
		expect((await getMyFlair(steamId, NOW)).progress.battlepassLevel).toBe(0);
		expect(await ownedIds(steamId)).toEqual(["hat-hard-hat", "name-shine"]);
	});

	test("opening the Loadout five times at once gives each item once", async () => {
		const { steamId } = await playerWithKills();
		const { failed } = await race(5, () => getMyFlair(steamId, NOW));
		expect(failed).toEqual([]);
		expect(await FlairUnlockModel.countDocuments({ steamId })).toBe(1);
		expect(await ownedIds(steamId)).toEqual(["backdrop-caution"]);
	});

	test("earned items are kept when the numbers drop again", async () => {
		const { steamId } = await playerWithKills();
		await getMyFlair(steamId, NOW);
		await ProfileModel.updateOne({ steamId }, { $set: { "stats.kills": 0 } });
		expect((await getMyFlair(steamId, NOW)).owned).toContain(
			"backdrop-caution"
		);
	});
});
