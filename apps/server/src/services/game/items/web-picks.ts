// What the website changes in one loadout slot, saved together with its rolls:
// the game shows a stored roll of a slot that shuffles by itself before any
// pick (./loadout-section), so a pick ends that roll, as one made in game does
// (./loadout, #4287). The player sees the change until the next shuffle (#5846).
import { presetOfLayer } from "@hype/contracts/loadout-presets";
import { NAME_TAG_SLOT_KEY } from "@hype/contracts/name-tags";
import { withTransaction } from "@hype/db/lib/tx";

import {
	equipItem,
	type Owner,
	randomizeSlot,
	unequipSlot,
} from "../../inventory";
import type { ClientSession } from "../core/types";
import { readAutoShuffle } from "./auto-shuffle";
import { slotKeyOfId } from "./common";
import {
	dropRoll,
	dropShuffled,
	partnerTagItem,
	rerollPartnerOnClash,
	rollOwnerOf,
	rollRandomSlots,
	touchLoadout,
	WEBSITE_ROLL,
} from "./rolls";

/** Puts a copy in a slot of a preset, or of one class of it (`layer`). */
export async function equipFromWebsite(
	web: Owner,
	inventoryId: string,
	layer: number,
	slot: number
) {
	const owner = rollOwnerOf(web);
	const at = new Date();
	const equipped = await withTransaction(async (session) => {
		const view = await equipItem(owner, inventoryId, layer, slot, { session });
		const key = slotKeyOfId(slot);
		if (key) {
			await dropRoll(owner.userId, layer, key, session);
			await dropShuffled(
				owner.userId,
				presetOfLayer(layer),
				layer,
				key,
				session
			);
			await rerollPartnerOnClash(
				{ eventId: WEBSITE_ROLL, occurredAt: at, session },
				owner,
				layer,
				key,
				String(view.item.itemId)
			);
		}
		return view;
	});
	await touchLoadout(owner.steamId, at);
	return equipped;
}

/** Takes what is in a slot off. */
export async function unequipFromWebsite(
	web: Owner,
	layer: number,
	slot: number
) {
	const owner = rollOwnerOf(web);
	const at = new Date();
	const emptied = await withTransaction(async (session) => {
		const view = await unequipSlot(owner, layer, slot, session);
		const key = slotKeyOfId(slot);
		if (key) {
			await dropRoll(owner.userId, layer, key, session);
			await dropShuffled(
				owner.userId,
				presetOfLayer(layer),
				layer,
				key,
				session
			);
		}
		return view;
	});
	await touchLoadout(owner.steamId, at);
	return emptied;
}

/**
 * Website "Random Item": set the slot to random and roll it in the same
 * transaction, so the slot is filled in game without a reconnect.
 */
export async function randomizeAndRoll(
	web: Owner,
	layer: number,
	slot: number
): Promise<void> {
	const owner = rollOwnerOf(web);
	const key = slotKeyOfId(slot);
	const at = new Date();
	await withTransaction(async (session) => {
		await randomizeSlot(owner, layer, slot, session);
		if (key) {
			await rollRandomSlots(
				{ eventId: WEBSITE_ROLL, occurredAt: at, session },
				owner,
				layer,
				{ only: [key] }
			);
			await dropShuffled(
				owner.userId,
				presetOfLayer(layer),
				layer,
				key,
				session
			);
		}
	});
	await touchLoadout(owner.steamId, at);
}

/**
 * After a class was copied to everyone: a "Random Item" name tag slot that shows
 * the tag of the other name tag slot rolls again, whichever of the two the class
 * brought. Part of the transaction of the copy (../../inventory/presets/edit.ts).
 */
export async function rerollDoubledTag(
	web: Owner,
	layer: number,
	session: ClientSession
): Promise<void> {
	const owner = rollOwnerOf(web);
	const ctx = { eventId: WEBSITE_ROLL, occurredAt: new Date(), session };
	const auto = await readAutoShuffle(owner.userId, layer, session);
	const { back, front } = NAME_TAG_SLOT_KEY;
	for (const [key, other] of [
		[front, back],
		[back, front],
	] as const) {
		// biome-ignore-start lint/performance/noAwaitInLoops: two slots, one after the other in one transaction
		const shown = await partnerTagItem(
			owner.userId,
			layer,
			other,
			{ rolledNow: new Map(), shuffled: auto?.keys.has(key) ?? false },
			session
		);
		if (shown) {
			await rerollPartnerOnClash(ctx, owner, layer, key, shown);
		}
		// biome-ignore-end lint/performance/noAwaitInLoops: two slots, one after the other in one transaction
	}
}
