/// <reference types="bun" />
// What the home page banner reads (#187, #1525): the packet the player took
// and can open there.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { RED_PACKET_PLAY_SECONDS } from "@hype/contracts/lunar-new-year";
import {
	InventoryItemModel,
	ItemClaimModel,
	ServerPlaytimeModel,
} from "@hype/db";

import {
	currentOwner,
	makeItem,
	setupInventoryDatabase,
} from "./inventory.fixtures";
import { claimRedPacket, RED_PACKET_ITEM, redPacketState } from "./red-packet";

const FESTIVAL = new Date("2027-02-10T12:00:00Z");
const AFTER = new Date("2027-03-10T12:00:00Z");

setupInventoryDatabase();

beforeAll(async () => {
	// A claim writes in a transaction: its collection has to exist.
	await ItemClaimModel.createCollection();
}, 60_000);

beforeEach(async () => {
	await makeItem({ ...RED_PACKET_ITEM });
	await ServerPlaytimeModel.updateOne(
		{ steamId: currentOwner().steamId },
		{ $set: { total: RED_PACKET_PLAY_SECONDS } },
		{ upsert: true }
	);
});

describe("the red packet the banner can open", () => {
	test("is none before the player took theirs", async () => {
		expect(await redPacketState(currentOwner(), FESTIVAL)).toEqual({
			claimed: false,
			eligible: true,
			packetId: null,
			year: 2027,
		});
	});

	test("is the copy in the inventory once taken", async () => {
		const owner = currentOwner();
		await claimRedPacket(owner, FESTIVAL);
		const copy = await InventoryItemModel.findOne({
			userId: owner.userId,
		}).lean();
		const state = await redPacketState(owner, FESTIVAL);
		expect(state.claimed).toBe(true);
		expect(copy).not.toBeNull();
		expect(state.packetId).toBe(String(copy?._id));
	});

	test("is none again when it was opened or given away", async () => {
		const owner = currentOwner();
		await claimRedPacket(owner, FESTIVAL);
		await InventoryItemModel.deleteMany({ userId: owner.userId });
		expect(await redPacketState(owner, FESTIVAL)).toMatchObject({
			claimed: true,
			packetId: null,
		});
	});

	test("is none outside the festival", async () => {
		const owner = currentOwner();
		await claimRedPacket(owner, FESTIVAL);
		expect((await redPacketState(owner, AFTER)).packetId).toBeNull();
	});
});
