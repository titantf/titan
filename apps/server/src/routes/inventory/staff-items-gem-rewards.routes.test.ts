// An item is sold for gems or given as a reward, never both (#233): every
// place that gives an item for sure refuses its price in gems, and what staff
// pick as a reward refuses an item sold for gems.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { AGENT_TAGS_TOTAL } from "@hype/contracts/agent-tags";
import {
	BOUNTY_HEAD_FUNCTION,
	BOUNTY_HEAD_ITEM_TYPE,
	BOUNTY_HEAD_LEGACY_ID,
} from "@hype/contracts/bounty-head-item";
import { idOfPiece } from "@hype/contracts/flair-piece";
import { PIECE_START } from "@hype/contracts/flair-piece-options";
import { RED_PACKET_LEGACY_ID } from "@hype/contracts/lunar-new-year";
import { MEDAL_ITEM_TYPE } from "@hype/contracts/medal-items";
import { PET_EGG_ITEM_TYPE, PET_ITEM_TYPE } from "@hype/contracts/pets";
import {
	SITE_FLAIR_IDS,
	SITE_ITEM_TYPE,
	SITE_WARDROBE_IDS,
	siteItemFunction,
	siteItemLegacyId,
} from "@hype/contracts/site-items";

import {
	type Cast,
	call,
	changesFor,
	createItem,
	db,
	eachInTurn,
	errorCode,
	errorOf,
	ITEMS,
	patchItem,
	seedItem,
	setUpCast,
	tearDown,
} from "../../testing/staff-items-harness";

// After the harness has set the test environment.
const { assertRewardItems } = await import(
	"../../services/challenges/factory-rewards"
);
const { SEASON_PACKS } = await import("../../services/challenges/season-pack");
const { FIRST_STEPS } = await import(
	"../../services/challenges/first-steps-pack"
);
const { AGENT_TAG_FIRST_ID } = await import("../../services/events/agent-tags");
const { FRAGMENTS } = await import("../../services/game/economy/loot");
const { EARNED_LOOKS } = await import("../../services/medals/locked");
const { LEGACY_REWARD_IDS } = await import(
	"../../services/game/challenges-contracts/rewards"
);
const { BIRTHDAY_MYSTERY_BOX_ID, CHEST_ITEM_IDS } = await import(
	"../../services/game/economy/levelup"
);
const { isCatalogueLook, isCodeReward } = await import(
	"../../services/inventory/staff-items/gem-reward-guard"
);
const { valuesOf } = await import("../../services/inventory/staff-items/dto");
const { planPlacement } = await import(
	"../../services/inventory/staff-items/workshop-place"
);

const GEMS = { currency: "gems", currencyPrice: 200, price: 0 };
const HOUR = 3_600_000;
const newId = () => new db.mongoose.Types.ObjectId();
const later = () => new Date(Date.now() + HOUR);
const before = () => new Date(Date.now() - HOUR);

let cast: Cast;
let seq = 0;

const priceInGems = (id: string, more: Record<string, unknown> = {}) =>
	patchItem(id, cast.root, {
		...GEMS,
		confirmFree: true,
		confirmOwned: true,
		reason: "sold for gems",
		...more,
	});

const codeOf = async (work: Promise<unknown>): Promise<string> => {
	try {
		await work;
		return "";
	} catch (error) {
		return (error as { code?: string }).code ?? String(error);
	}
};

const tournament = (itemId: string, more: Record<string, unknown> = {}) =>
	db.TournamentModel.create({
		createdById: cast.root.id,
		name: "Cup",
		rewards: [{ fromPlace: 1, items: [{ itemId, quantity: 1 }], toPlace: 1 }],
		...more,
	});

const playerContract = (itemId: string, more: Record<string, unknown> = {}) =>
	db.PlayerContractModel.create({
		authorId: cast.root.id,
		authorSteamId: cast.root.steamId,
		contractId: newId(),
		durationDays: 1,
		escrowCents: 0,
		feeCents: 0,
		itemRewards: [{ itemId, quantity: 1 }],
		name: "Staff contract",
		poolCents: 0,
		rewardCents: 0,
		runLimitHours: 1,
		slots: 1,
		status: "live",
		...more,
	});

const itemPart = (itemId: string) => ({ itemId, kind: "item", quantity: 1 });

const calendar = (more: Record<string, unknown>) => {
	seq += 1;
	return db.AdventCalendarModel.create({
		closesAt: later(),
		liveAt: before(),
		year: 2100 + seq,
		...more,
	});
};

const hunt = (prizeItemId: string, state: "cancelled" | "draft") => {
	seq += 1;
	return db.HuntModel.create({
		name: "A hunt",
		number: seq,
		prizeItemId,
		state,
	});
};

/** A look the shop sells; a door holds it by this id, not as an item. */
const LOOK = "frame-ring";
const LOOK_ID = siteItemLegacyId({ id: LOOK, source: "flair" });
const lookPart = { flairId: LOOK, kind: "flair" };

type Give = (itemId: string) => Promise<unknown>;

const GIVERS: [string, Give][] = [
	[
		"a campaign contract",
		(itemId) =>
			db.ChallengeRewardModel.create({ challengeId: newId(), itemId }),
	],
	[
		"the bonus of a campaign",
		(itemId) => db.ChallengeSetRewardModel.create({ itemId, setId: newId() }),
	],
	[
		"a contract",
		(itemId) =>
			db.GameContractRewardModel.create({ contractId: newId(), itemId }),
	],
	[
		"a battle pass",
		(itemId) =>
			db.BattlepassRewardModel.create({
				campaignId: newId(),
				itemId,
				level: 1,
			}),
	],
	["a tournament", (itemId) => tournament(itemId)],
	["a player contract", (itemId) => playerContract(itemId)],
	[
		"the Advent calendar",
		(itemId) =>
			calendar({
				doors: [{ date: "2100-12-01", day: 1, reward: [itemPart(itemId)] }],
			}),
	],
	[
		"the Advent calendar",
		(itemId) => calendar({ streakReward: [itemPart(itemId)] }),
	],
	["The Hunt", (itemId) => hunt(itemId, "draft")],
];

/** Rewards that are over, or that a player pays with their own copies. */
const NOT_GIVEN: Give[] = [
	(itemId) => tournament(itemId, { rewardsPaidAt: before() }),
	(itemId) => tournament(itemId, { status: "cancelled" }),
	(itemId) => playerContract(itemId, { itemsHeld: true }),
	(itemId) => playerContract(itemId, { settledAt: before() }),
	(itemId) =>
		calendar({ closesAt: before(), streakReward: [itemPart(itemId)] }),
	(itemId) => hunt(itemId, "cancelled"),
];

beforeAll(async () => {
	cast = await setUpCast();
}, 120_000);

afterAll(tearDown);

describe("an item players get as a reward", () => {
	test("gets no price in gems, wherever it is given", async () => {
		await eachInTurn(GIVERS, async ([name, give]) => {
			const id = await seedItem();
			await give(id);
			const res = await priceInGems(id);
			expect([name, res.status]).toEqual([name, 409]);
			const error = await errorOf(res);
			expect(error.code).toBe("ITEM_GEMS_REWARD");
			expect(error.message).toContain(`from ${name}.`);
			expect(await db.StoreItemModel.findById(id).lean()).toMatchObject({
				price: 500,
			});
			expect(await changesFor(id)).toHaveLength(0);
		});
	});

	test("gets one when the reward is over, or is a player's own copy", async () => {
		await eachInTurn(NOT_GIVEN, async (give) => {
			const id = await seedItem();
			await give(id);
			expect((await priceInGems(id)).status).toBe(200);
			expect(await db.StoreItemModel.findById(id).lean()).toMatchObject(GEMS);
		});
	});

	test("gets none when it is a look in the Advent calendar", async () => {
		const id = await seedItem({ legacyId: LOOK_ID });
		await eachInTurn(
			[
				{ doors: [{ date: "2100-12-01", day: 1, reward: [lookPart] }] },
				{ streakReward: [lookPart] },
			],
			async (holds) => {
				const { _id } = await calendar(holds);
				const error = await errorOf(await priceInGems(id));
				expect(error.code).toBe("ITEM_GEMS_REWARD");
				expect(error.message).toContain("from the Advent calendar.");
				await db.AdventCalendarModel.deleteOne({ _id });
			}
		);
		// In no calendar any more, and still sold for credits.
		expect(await errorCode(await priceInGems(id))).toBe("ITEM_GEMS_LOOK");
		// A legacy id is one item's: later tests seed this look again.
		await db.StoreItemModel.deleteOne({ _id: id });
	});

	test("gets none when the code itself gives it", async () => {
		await eachInTurn(
			[
				{ legacyId: 14_800, type: "Trail" },
				{ legacyId: 3994 },
				{ type: PET_EGG_ITEM_TYPE },
				{ function: "Item_Nuke", type: "Consumable" },
				{ type: MEDAL_ITEM_TYPE },
			],
			async (fields) => {
				const res = await priceInGems(await seedItem(fields));
				expect(res.status).toBe(409);
				expect(await errorCode(res)).toBe("ITEM_GEMS_REWARD");
			}
		);
	});

	test("is not made of an item sold for gems, nor made new as one", async () => {
		const nuke = { function: "Item_Nuke", type: "Consumable" };
		const egg = { type: PET_EGG_ITEM_TYPE };
		await eachInTurn([nuke, egg], async (fields) => {
			const id = await seedItem({ ...GEMS });
			const edited = await patchItem(id, cast.root, {
				...fields,
				reason: "another kind",
			});
			expect(edited.status).toBe(409);
			expect(await errorCode(edited)).toBe("ITEM_GEMS_REWARD");
			expect(await changesFor(id)).toHaveLength(0);
			const name = `New ${fields.type}`;
			const made = await createItem(cast.root, {
				...GEMS,
				...fields,
				name,
				quality: "Rare",
				reason: "sold for gems",
			});
			expect(made.status).toBe(409);
			expect(await errorCode(made)).toBe("ITEM_GEMS_REWARD");
			expect(await db.StoreItemModel.countDocuments({ name })).toBe(0);
		});
	});

	test("cannot get its price back with a revert", async () => {
		const id = await seedItem();
		expect((await priceInGems(id)).status).toBe(200);
		const credits = await patchItem(id, cast.root, {
			currency: "credits",
			currencyPrice: 0,
			price: 500,
			reason: "back to credits",
		});
		expect(credits.status).toBe(200);
		await db.ChallengeRewardModel.create({ challengeId: newId(), itemId: id });
		const [change] = await changesFor(id);
		const body = { confirmFree: true, confirmOwned: true, reason: "undo" };
		const res = await call(
			"POST",
			`${ITEMS}/${id}/changes/${String(change?._id)}/revert`,
			{ body, user: cast.root }
		);
		expect(res.status).toBe(409);
		expect(await errorCode(res)).toBe("ITEM_GEMS_REWARD");
	});

	test("still takes every other edit, and a price in credits", async () => {
		const id = await seedItem({ ...GEMS });
		await db.ChallengeRewardModel.create({ challengeId: newId(), itemId: id });
		expect(
			(await patchItem(id, cast.root, { description: "Shiny" })).status
		).toBe(200);
		const dearer = await patchItem(id, cast.root, {
			currencyPrice: 300,
			reason: "dearer",
		});
		expect(await errorCode(dearer)).toBe("ITEM_GEMS_REWARD");
		const credits = await patchItem(id, cast.root, {
			currency: "credits",
			currencyPrice: 0,
			price: 500,
			reason: "not for gems",
		});
		expect(credits.status).toBe(200);
	});
});

describe("a look of the site", () => {
	const AVATAR = "avatar-undefeated"; // a pose still sold
	const lookFunction = siteItemFunction({ id: LOOK, source: "flair" });

	test("gets no price in gems, as it is sold for credits too", async () => {
		await eachInTurn(
			[
				{ legacyId: LOOK_ID },
				{ legacyId: siteItemLegacyId({ id: AVATAR, source: "wardrobe" }) },
				// Only its function tells what it is.
				{ function: lookFunction },
				{ function: siteItemFunction({ id: AVATAR, source: "wardrobe" }) },
			],
			async (fields) => {
				const id = await seedItem({ ...fields, type: SITE_ITEM_TYPE });
				const res = await priceInGems(id);
				expect(res.status).toBe(409);
				const error = await errorOf(res);
				expect(error.code).toBe("ITEM_GEMS_LOOK");
				expect(error.message).toContain("also sold for credits");
				expect(await changesFor(id)).toHaveLength(0);
				await db.StoreItemModel.deleteOne({ _id: id });
			}
		);
	});

	test("is not made new by its function either", async () => {
		const name = "Another thin ring";
		const made = await createItem(cast.root, {
			...GEMS,
			function: lookFunction,
			name,
			quality: "Rare",
			reason: "sold for gems",
			type: SITE_ITEM_TYPE,
		});
		// The editor takes the function of a Workshop look only.
		expect(made.status).toBe(400);
		expect(await errorCode(made)).toBe("ITEM_FUNCTION_UNKNOWN");
		expect(await db.StoreItemModel.countDocuments({ name })).toBe(0);
	});

	test("gets one when a player made it in the Workshop", async () => {
		const id = await seedItem({
			function: siteItemFunction({
				id: idOfPiece(PIECE_START.frame, true),
				source: "flair",
			}),
			type: SITE_ITEM_TYPE,
		});
		expect((await priceInGems(id)).status).toBe(200);
		expect(await db.StoreItemModel.findById(id).lean()).toMatchObject(GEMS);
	});

	test("is known in both catalogues", () => {
		const isLook = (source: "flair" | "wardrobe") => (id: string) =>
			isCatalogueLook({ legacyId: siteItemLegacyId({ id, source }) }) &&
			isCatalogueLook({ function: siteItemFunction({ id, source }) });
		expect(SITE_FLAIR_IDS.every(isLook("flair"))).toBe(true);
		expect(SITE_WARDROBE_IDS.every(isLook("wardrobe"))).toBe(true);
		expect(isCatalogueLook({ function: "Item_Refund" })).toBe(false);
		expect(isCatalogueLook({ legacyId: 999_999 })).toBe(false);
		expect(isCatalogueLook({})).toBe(false);
	});
});

describe("the items the code gives", () => {
	const ofLegacy = (legacyId: number) => ({
		_id: newId(),
		legacyId,
		type: "Miscellaneous",
	});

	test("are all known, also those of a new campaign of the site", () => {
		const given = [
			...SEASON_PACKS.flatMap(({ challenges, rewards = [] }) => [
				...rewards,
				...challenges.flatMap((challenge) => challenge.rewards ?? []),
			]),
			...FIRST_STEPS.flatMap(({ rewards }) => rewards),
		].map(({ itemLegacyId }) => itemLegacyId);
		const ids = new Set([
			...given,
			...Object.values(CHEST_ITEM_IDS),
			...Object.values(LEGACY_REWARD_IDS),
			...Object.values(FRAGMENTS).map(({ itemId }) => itemId),
			...EARNED_LOOKS,
			BIRTHDAY_MYSTERY_BOX_ID,
			RED_PACKET_LEGACY_ID,
			BOUNTY_HEAD_LEGACY_ID,
			AGENT_TAG_FIRST_ID,
			AGENT_TAG_FIRST_ID + AGENT_TAGS_TOTAL - 1,
			// Lucky Coin boxes and the Basket of Eggs.
			3686,
			3687,
			3688,
			5073,
		]);
		expect([...ids].filter((id) => !isCodeReward(ofLegacy(id)))).toEqual([]);
	});

	test("are known by type, function or a legacy id kept as text too", () => {
		const given = [
			{ function: "Item_Nuke", type: "Consumable" },
			{ function: BOUNTY_HEAD_FUNCTION },
			{ type: BOUNTY_HEAD_ITEM_TYPE },
			{ type: MEDAL_ITEM_TYPE },
			{ type: PET_EGG_ITEM_TYPE },
			{ type: PET_ITEM_TYPE },
			{ legacyId: String(RED_PACKET_LEGACY_ID) },
		];
		expect(
			given.filter((item) => !isCodeReward({ _id: newId(), ...item }))
		).toEqual([]);
	});

	test("are not every item", () => {
		expect(isCodeReward(ofLegacy(999_999))).toBe(false);
		expect(isCodeReward(ofLegacy(AGENT_TAG_FIRST_ID - 1))).toBe(false);
		expect(isCodeReward(ofLegacy(AGENT_TAG_FIRST_ID + AGENT_TAGS_TOTAL))).toBe(
			false
		);
		expect(isCodeReward({ _id: newId(), function: "Item_DudNuke" })).toBe(
			false
		);
		expect(isCodeReward({ _id: newId(), type: "Trail" })).toBe(false);
	});
});

describe("an item sold for gems", () => {
	test("is no reward of a campaign, not even for root", async () => {
		const sold = await seedItem(GEMS);
		const other = await seedItem();
		const pick = (itemId: string) =>
			codeOf(assertRewardItems([{ itemId, quantity: 1 }], { isRoot: true }));
		expect(await pick(other)).toBe("");
		expect(await pick(sold)).not.toBe("");
	});

	test("does not go from the Workshop to the battle pass", async () => {
		const season = await db.CampaignModel.create({
			endsAt: later(),
			name: "Season",
			slug: "gem-rewards",
			startsAt: before(),
		});
		const submissionId = newId();
		await db.WorkshopPlacementModel.create({
			destination: `battlepass:${String(season._id)}`,
			submissionId,
		});
		const plan = (fields: Record<string, unknown>) =>
			codeOf(
				planPlacement(
					{ _id: submissionId },
					valuesOf({ _id: newId(), ...fields })
				)
			);
		expect(await plan(GEMS)).toBe("ITEM_GEMS_REWARD");
		expect(await plan({ price: 500 })).toBe("");
	});
});
