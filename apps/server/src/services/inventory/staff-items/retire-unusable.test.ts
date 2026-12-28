/// <reference types="bun" />

/** Consumables no live server can use leave the shop and the drops once (#3539). */
import { describe, expect, test } from "bun:test";
import { StoreItemChangeModel, StoreItemModel, UserModel } from "@hype/db";

import { setupHistoryDb } from "../history-test-helpers";
import {
	RETIRE_UNUSABLE_REASON,
	retireUnusableItemsOnce,
} from "./retire-unusable";

setupHistoryDb();

const makeRoot = () =>
	UserModel.create({
		email: "owner@steam.invalid",
		name: "Owner",
		role: "root",
		steamId: "76561198000003539",
	});

const makeConsumable = async (fn: string, retiredAt?: Date) => {
	const item = await StoreItemModel.create({
		function: fn,
		name: fn,
		price: 3999,
		quality: "Common",
		type: "Consumable",
		...(retiredAt ? { retiredAt } : {}),
	});
	return String(item._id);
};

const retiredAtOf = async (id: string) =>
	(await StoreItemModel.findById(id).lean())?.retiredAt ?? null;

describe("retireUnusableItemsOnce", () => {
	test("retires both items once and no other; a restore stays", async () => {
		await makeRoot();
		const ring = await makeConsumable("Item_SSfSS");
		const disc = await makeConsumable("Item_JuggernautDisc");
		const nuke = await makeConsumable("Item_Nuke");

		expect(await retireUnusableItemsOnce()).toBe(2);
		expect(await retiredAtOf(ring)).toBeInstanceOf(Date);
		expect(await retiredAtOf(disc)).toBeInstanceOf(Date);
		expect(await retiredAtOf(nuke)).toBeNull();
		const changes = await StoreItemChangeModel.find().lean();
		expect(changes.map(({ action, reason }) => ({ action, reason }))).toEqual([
			{ action: "retire", reason: RETIRE_UNUSABLE_REASON },
			{ action: "retire", reason: RETIRE_UNUSABLE_REASON },
		]);

		await StoreItemModel.updateOne({ _id: disc }, { $unset: { retiredAt: 1 } });
		expect(await retireUnusableItemsOnce()).toBeNull();
		expect(await retiredAtOf(disc)).toBeNull();
	});

	test("leaves an item staff retired before as it is", async () => {
		await makeRoot();
		const before = new Date("2026-01-01T00:00:00Z");
		const ring = await makeConsumable("Item_SSfSS", before);
		const disc = await makeConsumable("Item_JuggernautDisc");

		expect(await retireUnusableItemsOnce()).toBe(1);
		expect(await retiredAtOf(ring)).toEqual(before);
		expect(await retiredAtOf(disc)).toBeInstanceOf(Date);
	});

	test("waits for a staff account", async () => {
		await makeConsumable("Item_SSfSS");
		expect(await retireUnusableItemsOnce()).toBeNull();

		await makeRoot();
		expect(await retireUnusableItemsOnce()).toBe(1);
	});
});
