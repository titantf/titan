/// <reference types="bun" />

/** Text items without a picture get one, and two names are corrected, once (#4808). */
import { describe, expect, test } from "bun:test";
import { TITLE_ITEM_IMAGE } from "@hype/contracts/player-titles";
import { StoreItemChangeModel, StoreItemModel, UserModel } from "@hype/db";

import { setupHistoryDb } from "../history-test-helpers";
import { FIX_ITEM_LOOKS_REASON, fixItemLooksOnce } from "./fix-item-looks";

setupHistoryDb();

const ERROR_404 = "Gravestone Message: Error 404: Skill not found";
const SONG = "Dispenser Music: Dragon Ball Z - Super Buu Theme Theme (Sped Up)";
const SONG_FIXED = "Dispenser Music: Dragon Ball Z - Super Buu Theme (Sped Up)";

const makeRoot = () =>
	UserModel.create({
		email: "owner@steam.invalid",
		name: "Owner",
		role: "root",
		steamId: "76561198000004808",
	});

const makeItem = async (
	type: string,
	name: string,
	image?: string,
	quality = "Legendary"
) => {
	const item = await StoreItemModel.create({
		function: "#FFFFFF|text",
		name,
		price: 67_000,
		quality,
		type,
		...(image ? { image } : {}),
	});
	return String(item._id);
};

const looksOf = async (id: string) => {
	const item = await StoreItemModel.findById(id).lean();
	return { image: item?.image, name: item?.name };
};

describe("fixItemLooksOnce", () => {
	test("gives the pictures and names once, with history; other items stay", async () => {
		await makeRoot();
		const own = "/assets/images/items/own.png";
		const stone = await makeItem("Gravestone Message", ERROR_404);
		const mythic = await makeItem(
			"Gravestone Message",
			ERROR_404,
			undefined,
			"Mythic"
		);
		const leave = await makeItem("Leave Message", "Ragequit");
		const song = await makeItem("Dispenser Music", SONG, own);
		const kept = await makeItem("Gravestone Message", "With a picture", own);
		const badge = await makeItem("Badge", "Ragequit", own);

		const report = await fixItemLooksOnce();
		expect(report?.skipped).toEqual([]);
		expect(report?.changed).toHaveLength(4);
		expect(await looksOf(stone)).toEqual({
			image: TITLE_ITEM_IMAGE,
			name: ERROR_404,
		});
		expect(await looksOf(mythic)).toEqual({
			image: TITLE_ITEM_IMAGE,
			name: ERROR_404,
		});
		expect(await looksOf(leave)).toEqual({
			image: TITLE_ITEM_IMAGE,
			name: "Leave Message: Ragequit",
		});
		expect(await looksOf(song)).toEqual({ image: own, name: SONG_FIXED });
		expect(await looksOf(kept)).toEqual({ image: own, name: "With a picture" });
		expect(await looksOf(badge)).toEqual({ image: own, name: "Ragequit" });

		const changes = await StoreItemChangeModel.find().lean();
		expect(changes).toHaveLength(4);
		expect(
			changes.every(
				(row) => row.action === "edit" && row.reason === FIX_ITEM_LOOKS_REASON
			)
		).toBe(true);

		await StoreItemModel.updateOne({ _id: leave }, { name: "Ragequit" });
		expect(await fixItemLooksOnce()).toBeNull();
		expect((await looksOf(leave)).name).toBe("Ragequit");
	});

	test("waits for a staff account", async () => {
		await makeItem("Leave Message", "Ragequit");
		expect(await fixItemLooksOnce()).toBeNull();

		await makeRoot();
		expect((await fixItemLooksOnce())?.changed).toEqual([
			"Leave Message: Ragequit",
		]);
	});
});
