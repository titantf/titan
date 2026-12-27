// Shared helpers of the Pet Week suites (#2592): the pack on its real dates,
// the clock, the player's goals, meals and minutes with a pet
// (pet-week-run.test.ts, pet-week-edges.test.ts).
import { expect, setSystemTime } from "bun:test";
import { type PetFoodKey, petFoodFunction } from "@hype/contracts/pets/care";
import { petEggFunction } from "@hype/contracts/pets/eggs";
import {
	ChallengeModel,
	InventoryItemModel,
	LedgerEntryModel,
	StoreItemModel,
	UserChallengeModel,
} from "@hype/db";

import { startLiveSets } from "../../challenges/auto-start";
import { ensureModeModules } from "../../challenges/mode-modules";
import { PET_WEEK } from "../../challenges/pet-week-pack";
import { ensureSeasonPack } from "../../challenges/season-pack";
import { giveCopy, type Player } from "../../inventory/history-test-helpers";
import { ensurePetItems, FOUND_EGGS } from "../../inventory/pet-items";
import { feedPet } from "../../inventory/pets/care";
import { createSimServer } from "../testing/sim";
import { A, suite } from "./challenges-contracts.fixtures";

export const OPEN = "2027-01-02T16:00:00Z";
/** Long enough before now to report the minutes below. */
const JOINED = 560;

/** The pack made on 30 December, before it opens. */
export async function prepare() {
	setSystemTime(new Date("2026-12-30T12:00:00Z"));
	suite.sim = await createSimServer(suite.app);
	await ensureModeModules();
	await StoreItemModel.insertMany([
		{ legacyId: 2302, name: "XP", type: "Display" },
		{ legacyId: 2303, name: "Gems", type: "Display" },
	]);
	await ensurePetItems();
	await ensurePetItems(FOUND_EGGS);
	expect(await ensureSeasonPack(PET_WEEK)).toMatchObject({ created: true });
}

/** Moves the clock; A leaves before and has been on for a while after it. */
export async function clockTo(time: string) {
	suite.sim.disconnect(A);
	await suite.sim.drain();
	setSystemTime(new Date(time));
	suite.sim.connect(A, undefined, suite.sim.now() - JOINED);
	await suite.sim.drain();
	// The job that hands out a pack that has opened runs every minute.
	await startLiveSets();
}

/** The player's row of the goal that `module` counts, if they have one. */
export async function rowOf({ userId }: Player, module: string) {
	const name = PET_WEEK.challenges.find((c) => c.module === module)?.name;
	const goal = await ChallengeModel.findOne({ name }).lean();
	return await UserChallengeModel.findOne({
		challengeId: goal?._id,
		userId,
	}).lean();
}

export const progressOf = async (player: Player, module: string) =>
	(await rowOf(player, module))?.progress ?? null;

/** Puts a goal where hours of play would have it. */
export async function progressTo(
	player: Player,
	module: string,
	progress: number
) {
	const row = await rowOf(player, module);
	await UserChallengeModel.updateOne({ _id: row?._id }, { $set: { progress } });
}

export async function itemOf(functionText: string) {
	const item = await StoreItemModel.findOne({ function: functionText }).lean();
	if (!item) {
		throw new Error(`no item ${functionText}`);
	}
	return item._id;
}

export const COMMON_EGG = petEggFunction("common");

export async function held({ userId }: Player, functionText: string) {
	const itemId = await itemOf(functionText);
	return await InventoryItemModel.find({ itemId, userId }).lean();
}

export const setFood = (petId: string, food: number) =>
	InventoryItemModel.updateOne({ _id: petId }, { $set: { "pet.food": food } });

/** Feed the pet on the website, with a food the player is given for it. */
export async function feed(player: Player, petId: string, food: PetFoodKey) {
	await giveCopy(player, await itemOf(petFoodFunction(food)));
	return await feedPet(player, petId, food, { via: "applied" });
}

/** A meal for a pet that is hungry again. */
export async function meal(player: Player, petId: string) {
	await setFood(petId, 10);
	await feed(player, petId, "bread");
}

/** Queues a report of `seconds` of play that ended `ago` seconds before now. */
export function played(seconds: number, ago: number) {
	const to = suite.sim.now() - ago;
	suite.sim.counter(A, "playtime:red", seconds);
	suite.sim.flushCounters(A, { from: to - seconds, to });
}

/** The Gems the finished pack paid, one number for each time. */
export async function gemsPaid({ userId }: Player) {
	const rows = await LedgerEntryModel.find({
		currency: "gems",
		reason: {
			$in: ["game:challenges.setCompleted", "site:challenges.setCompleted"],
		},
		userId,
	}).lean();
	return rows.map(({ delta }) => delta);
}
