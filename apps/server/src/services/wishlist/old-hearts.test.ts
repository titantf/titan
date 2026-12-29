// The one-time step that keeps old shop favourites private (#4987), on a real
// database. Run: cd apps/server && bun test src/services/wishlist/old-hearts.test.ts
import { beforeEach, expect, test } from "bun:test";
import { mongoose, ProfileModel, StoreFavouriteModel } from "@hype/db";

import {
	makeItem,
	makeUser,
	type Oid,
	profileOf,
	setupTestDb,
} from "../commerce/test-helpers";
import { keepOldHeartsPrivateOnce, OLD_HEARTS_ID } from "./old-hearts";

setupTestDb("wish-old-hearts");

const markers = () =>
	mongoose.connection.collection<{ _id: string; players: number }>(
		"data_migrations"
	);

beforeEach(async () => {
	await Promise.all([
		markers().deleteMany({}),
		ProfileModel.deleteMany({}),
		StoreFavouriteModel.deleteMany({}),
	]);
});

const heart = async (userId: Oid) =>
	StoreFavouriteModel.create({ itemId: await makeItem(), userId });
const choiceOf = async (userId: Oid) => {
	const settings = (await profileOf(userId))?.settings;
	return [settings?.wishlist ?? null, settings?.wishlistAsk ?? null];
};

test("old hearts stay private with the question, a choice stays, others are left alone", async () => {
	const [old, chosen, none] = await Promise.all([
		makeUser(),
		makeUser({}, { settings: { wishlist: "everyone" } }),
		makeUser(),
	]);
	await Promise.all([heart(old), heart(old), heart(chosen)]);
	expect(await keepOldHeartsPrivateOnce()).toBe(1);
	expect(await choiceOf(old)).toEqual(["private", true]);
	expect((await choiceOf(chosen))[0]).toBe("everyone");
	expect((await choiceOf(none))[0]).toBeNull();
	expect(await StoreFavouriteModel.countDocuments({})).toBe(3);
});

test("it runs once: a list started later is not made private", async () => {
	expect(await keepOldHeartsPrivateOnce()).toBe(0);
	const later = await makeUser();
	await heart(later);
	expect(await keepOldHeartsPrivateOnce()).toBeNull();
	expect((await choiceOf(later))[0]).toBeNull();
	expect(await markers().countDocuments({ _id: OLD_HEARTS_ID })).toBe(1);
});

test("two servers at the same moment leave one marker", async () => {
	const old = await makeUser();
	await heart(old);
	await Promise.all([keepOldHeartsPrivateOnce(), keepOldHeartsPrivateOnce()]);
	expect(await choiceOf(old)).toEqual(["private", true]);
	expect(await markers().countDocuments({ _id: OLD_HEARTS_ID })).toBe(1);
});
