// Lunar New Year red packets (titantf/titan#187, @hype/contracts/
// lunar-new-year). During the festival every player with enough play on
// Titan servers takes one free Red Packet a year from the home page banner.
// Opening it (the inventory's Use, ./use.ts `applyRedPacket`) pays a random
// amount of credits, one fair draw per packet. Unopened, it is an ordinary
// inventory item: it can be traded or given (a gift-only trade offer, a
// birthday gift, Secret Santa) under the normal transfer rules.
//
// The catalogue row is written by the ensure-released-items job (price 0, so
// it is never on sale) as soon as the API ships; nothing hands one out before
// the festival. The claim row and the copy are written in one transaction
// under ItemClaim's unique (userId, set) index, so a repeated or concurrent
// claim grants nothing.
import {
	lunarNewYearNow,
	RED_PACKET_DESCRIPTION,
	RED_PACKET_FUNCTION,
	RED_PACKET_IMAGE,
	RED_PACKET_LEGACY_ID,
	RED_PACKET_NAME,
	RED_PACKET_PLAY_SECONDS,
	RED_PACKET_WEIGHT_TOTAL,
	redPacketClaimSet,
	redPacketPrize,
} from "@hype/contracts/lunar-new-year";
import { InventoryItemModel, ItemClaimModel, StoreItemModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { randomInt } from "@hype/db/lib/fair";
import { withTransaction } from "@hype/db/lib/tx";

import { totalPlaySeconds } from "../advent/playtime";
import { getActiveBan } from "../core/bans";
import { InventoryError } from "./errors";
import { grantItems, type Owner } from "./items";
import { type CatalogItemDef, ensureReleasedItems } from "./released-items";
import { NOT_WRAPPED } from "./wrapped";

/** The red packet's catalogue row. Price 0: never sold, only given. */
export const RED_PACKET_ITEM: CatalogItemDef = {
	description: RED_PACKET_DESCRIPTION,
	function: RED_PACKET_FUNCTION,
	image: RED_PACKET_IMAGE,
	legacyId: RED_PACKET_LEGACY_ID,
	name: RED_PACKET_NAME,
	price: 0,
	quality: "Rare",
	type: "Miscellaneous",
};

/**
 * Adds the red packet to the catalogue when it is missing (1 or 0). A row from
 * before its 3D picture (#1428) gets the new one; a picture staff set stays.
 */
export async function ensureRedPacketItem(): Promise<number> {
	await StoreItemModel.updateOne(
		{ image: "art/items/red-packet.svg", legacyId: RED_PACKET_LEGACY_ID },
		{ $set: { image: RED_PACKET_IMAGE } }
	);
	return ensureReleasedItems([RED_PACKET_ITEM]);
}

/** One fair draw: credits in cents, from the published odds. */
export const drawRedPacket = (): number =>
	redPacketPrize(randomInt(0, RED_PACKET_WEIGHT_TOTAL));

/** The catalogue row, or null before the job wrote it. */
const redPacketDef = () =>
	StoreItemModel.findOne(
		{ function: RED_PACKET_FUNCTION, legacyId: RED_PACKET_LEGACY_ID },
		{ _id: 1 }
	).lean();

/** An unopened red packet `owner` holds and can open, or null. */
async function heldPacketId(owner: Owner): Promise<string | null> {
	const def = await redPacketDef();
	if (!def) {
		return null;
	}
	const copy = await InventoryItemModel.findOne(
		{ ...NOT_WRAPPED, itemId: def._id, userId: owner.userId },
		{ _id: 1 }
	).lean();
	return copy ? String(copy._id) : null;
}

export interface RedPacketState {
	/** The viewer took this year's red packet. */
	claimed: boolean;
	/** The viewer has the play time a claim needs. */
	eligible: boolean;
	/** Once claimed: an unopened packet the viewer holds, or null. */
	packetId: string | null;
	/** The festival running now, or null. */
	year: number | null;
}

/** What the home page banner shows the signed-in player at `now`. */
export async function redPacketState(
	owner: Owner,
	now: Date = new Date()
): Promise<RedPacketState> {
	const festival = lunarNewYearNow(now.getTime());
	if (!festival) {
		return { claimed: false, eligible: false, packetId: null, year: null };
	}
	const [claim, played] = await Promise.all([
		ItemClaimModel.exists({
			set: redPacketClaimSet(festival.year),
			userId: owner.userId,
		}),
		totalPlaySeconds(owner.steamId),
	]);
	return {
		claimed: Boolean(claim),
		eligible: played >= RED_PACKET_PLAY_SECONDS,
		packetId: claim ? await heldPacketId(owner) : null,
		year: festival.year,
	};
}

/**
 * Give `owner` this year's free red packet. Refused outside the festival,
 * while banned, under RED_PACKET_PLAY_SECONDS of total play and when the
 * packet was taken already (409 RED_PACKET_CLAIMED).
 */
export async function claimRedPacket(
	owner: Owner,
	now: Date = new Date()
): Promise<{ year: number }> {
	const festival = lunarNewYearNow(now.getTime());
	if (!festival) {
		throw new InventoryError(
			409,
			"RED_PACKET_CLOSED",
			"Red packets are given during the Lunar New Year only."
		);
	}
	if (await getActiveBan(owner.steamId, now)) {
		throw new InventoryError(
			403,
			"RED_PACKET_BANNED",
			"Banned players cannot take a red packet."
		);
	}
	if ((await totalPlaySeconds(owner.steamId)) < RED_PACKET_PLAY_SECONDS) {
		throw new InventoryError(
			409,
			"RED_PACKET_NEED_PLAY",
			`Play ${RED_PACKET_PLAY_SECONDS / 3600} hours on Titan servers to get a red packet.`
		);
	}
	const def = await redPacketDef();
	if (!def) {
		throw new InventoryError(
			404,
			"RED_PACKET_MISSING",
			"Red packets are not set up yet. Please try again in a few minutes."
		);
	}
	const set = redPacketClaimSet(festival.year);
	let claimed = false;
	try {
		await withTransaction(async (session) => {
			await ItemClaimModel.create([{ set, userId: owner.userId }], {
				session,
			});
			await grantItems(owner, def._id, 1, session, {
				cause: {
					activity: "lunar-new-year",
					origin: "event",
					ref: { id: String(owner.userId), type: "ItemClaim" },
				},
			});
		});
	} catch (error) {
		// The unique (userId, set) index: this player took it before.
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
		claimed = true;
	}
	if (claimed) {
		throw new InventoryError(
			409,
			"RED_PACKET_CLAIMED",
			"You already took your red packet this Lunar New Year."
		);
	}
	return { year: festival.year };
}
