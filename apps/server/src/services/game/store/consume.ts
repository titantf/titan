// `store.consume` and `store.consume.undelivered` (legacy
// titan/item/type/consumable.sp + consumable/**, rows 72–74, I4, I5).
//
// The server removes one owned unit atomically, auto-unequips the slot (legacy
// `Consumables_Unequip`: when it was the last unit, or always when the player
// has `reloadConsumable` off; the last unit is also unequipped from every
// other preset by inventory `pruneLoadout`) and applies the server-side part of the effect:
// grants through the reward kernel (Stack of Chests, Basket of Eggs), the
// quest replace reset (Quest Alter), the waiting Golden Key (#1050), the
// server's Party Pack XP boost (#1065), the Piñata's record of its fixed total
// (#1770), the Contract Booster (#1066) and the
// MvM Tour Ticket's mission-complete bonus (#295) and the Giftapult's gift to
// a random other player (#276, ./giftapult) and the Halloween spell that stays
// on for the session (#1681, ./spells). MvM-only items are refused off MvM
// (#1074, ./mvm-items). Every in-game effect is applied by
// titan-consumables from the `applied` result; when it cannot be delivered the
// plugin emits `store.consume.undelivered` and the unit is refunded once. An
// effect that staff gave a chance to fail (#310, ./fizzle) is rolled here: a
// failed use is spent, has `fizzled` in its result and is never refunded.
import { plainText } from "@hype/contracts/colour-codes";
import { layersOf } from "@hype/contracts/loadout-presets";
import { PINATA_FUNCTION } from "@hype/contracts/pinata";
import { pluralName } from "@hype/contracts/plural";
import {
	GameEventModel,
	GameStoreRefundModel,
	InventoryItemModel,
	LoadoutSlotModel,
	ProfileModel,
} from "@hype/db";
import {
	CONSUMABLE_FUNCTIONS,
	CONSUMABLE_SLOT_IDS,
	GIFTAPULT_FUNCTION,
	type GrantedItem,
	parseEventId,
	SERVER_SIDE_CONSUMABLES,
	SHOWDOWN_FUNCTION,
	type StoreConsumePayload,
	type StoreConsumeResult,
	type StoreConsumeUndeliveredPayload,
	type StoreItemRef,
	UNDELIVERED_WINDOW_SECONDS,
} from "@hype/game-contract";

import {
	armGoldenKey,
	collectableMessage,
	GOLDEN_KEY_ARMED_MESSAGE,
	GOLDEN_KEY_FUNCTION,
	grantItems,
	isCollectableTier,
	logCollectableRefused,
	pruneLoadout,
} from "../../inventory";
import { tradedCopies } from "../../inventory/auto-slot-rules";
import { endSpareCopy } from "../../inventory/spare-copy";
import { ITEM_WRAPPED, wrappedMessage } from "../../inventory/wrapped";
import { type MadeFrom, madeFrom } from "../../market/item-hold";
import {
	armContractBooster,
	CONTRACT_BOOSTER_FUNCTION,
} from "../challenges-contracts";
import { GameRejection } from "../core/errors";
import type { EventCtx, PlausibilityCtx } from "../core/registry";
import type { ObjectId } from "../core/types";
import {
	hangPinata,
	PARTY_PACK_FUNCTION,
	startPartyPack,
	unhangPinata,
} from "../economy";
import { activePreset } from "../items/common";
import { rollFizzle } from "./fizzle";
import { aimGiftapult, fireGiftapult, type GiftapultShot } from "./giftapult";
import { grantToServer } from "./grants";
import {
	countOwned,
	loadItem,
	ownerOf,
	type StoreItemDoc,
	toItemRef,
} from "./items";
import {
	grantTourTicketBonus,
	MVM_TOUR_TICKET_FUNCTION,
	requireMvmServer,
} from "./mvm-items";
import { alterQuest } from "./quest-alter";
import { closeShowdown } from "./showdown";
import { castSpell, uncastSpell } from "./spells";

const CONSUMABLES = new Set<string>(CONSUMABLE_FUNCTIONS);
const SERVER_SIDE = new Set<string>(SERVER_SIDE_CONSUMABLES);

export async function applyConsume(
	ctx: EventCtx,
	payload: StoreConsumePayload
): Promise<StoreConsumeResult> {
	const owner = ownerOf(ctx);
	const item = await loadItem(ctx, payload.itemRef);
	const fn = item.function ?? "";
	if (!((item.type ?? "").includes("Consumable") && CONSUMABLES.has(fn))) {
		ctx.reject(
			"NOT_CONSUMABLE",
			"This item is not meant to be used here. The item was not consumed."
		);
	}
	// Collectable tiers (Titanium, Holy, Divine, Grand, crafted Sacred) are
	// kept, never used (#821).
	if (isCollectableTier(item)) {
		logCollectableRefused(item, "consume");
		ctx.reject("COLLECTABLE", collectableMessage(item));
	}
	// MvM Cash Pack / Tour Ticket: NOT_MVM off MvM, before anything is removed.
	await requireMvmServer(ctx, fn);
	// Quest Alter needs quests-law: check before anything is removed.
	if (fn === "Item_QuestAlter") {
		await alterQuest(ctx, owner.userId);
	}
	// Golden Key (#1050): one waits at a time; a second is refused, not spent.
	if (
		fn === GOLDEN_KEY_FUNCTION &&
		!(await armGoldenKey(owner.userId, ctx.session))
	) {
		ctx.reject("GOLDEN_KEY_ARMED", GOLDEN_KEY_ARMED_MESSAGE);
	}
	// Party Pack (#1065): one live per server (PARTY_PACK_ACTIVE, not spent).
	if (fn === PARTY_PACK_FUNCTION) {
		await startPartyPack(ctx, owner);
	}
	// Piñata (#1770): the pieces it holds, picked up one by one (economy.loot).
	if (fn === PINATA_FUNCTION) {
		await hangPinata(ctx, owner);
	}
	// Contract Booster (#1066): CONTRACT_NONE / CONTRACT_PLAYER_JOB /
	// CONTRACT_BOOST_ACTIVE are refused here, before the unit is spent.
	if (fn === CONTRACT_BOOSTER_FUNCTION) {
		await armContractBooster(ctx, owner.userId);
	}
	// Halloween spells (#1681): SPELL_ACTIVE / SPELL_REPLACE before the unit is spent.
	await castSpell(ctx, owner, fn, payload.replace === true);
	// Giftapult (#276): NO_GIFT_RECIPIENT / REWARD_MISSING before the unit is spent.
	const giftapult =
		fn === GIFTAPULT_FUNCTION ? await aimGiftapult(ctx, owner) : null;
	const from = await spendUnit(ctx, owner, item);
	const remaining = await countOwned(ctx, owner.userId, item._id);

	const profile = await ProfileModel.findOne(
		{ userId: owner.userId },
		{
			"gameSettings.loadoutPreset": 1,
			"gameSettings.reloadConsumable": 1,
			name: 1,
			serverPresets: 1,
		},
		{ session: ctx.session }
	).lean<{
		gameSettings?: { loadoutPreset?: number; reloadConsumable?: boolean };
		name?: string;
		serverPresets?: unknown;
	}>();
	let unequipped = false;
	if (!profile?.gameSettings?.reloadConsumable || remaining <= 0) {
		const res = await LoadoutSlotModel.deleteMany(
			{
				itemId: item._id,
				// Of the preset itself and of each class that has its own pick.
				preset: { $in: layersOf(activePreset(profile, ctx.server)) },
				slot: CONSUMABLE_SLOT_IDS[payload.slot - 1],
				userId: owner.userId,
			},
			{ session: ctx.session }
		);
		unequipped = res.deletedCount > 0;
	}
	// Last copy gone: unequip it from every preset (website rule, `pruneLoadout`).
	if (remaining <= 0) {
		const pruned = await pruneLoadout(owner.userId, {
			itemIds: [item._id],
			session: ctx.session,
		});
		unequipped ||= pruned > 0;
	}
	if (unequipped) {
		ctx.touch(owner.steamId, "loadout");
	}
	ctx.touch(owner.steamId, "inventory");
	const fizzled = rollFizzle(item, payload.failChance);

	return {
		...(fizzled ? { fizzled } : {}),
		grants: await consumeGrants(ctx, owner, fn, {
			from,
			giftapult,
			name: profile?.name ?? "",
		}),
		item: toItemRef(item),
		questAltered: fn === "Item_QuestAlter",
		remaining,
		serverSide: SERVER_SIDE.has(fn),
		slot: payload.slot,
		unequipped,
	};
}

/** Removes the unit that is used (NOT_OWNED without one); returns its hold (#483). */
async function spendUnit(
	ctx: EventCtx,
	owner: { userId: ObjectId },
	item: StoreItemDoc
): Promise<MadeFrom> {
	// Through the item gateway: the used unit gets its history entry. One that
	// is in an open trade goes only when no other plain one is left (#4878). A
	// wrapped present (#1351) is never used: an unwrapped copy or nothing. The
	// reason is given for their own present only: for one of somebody else it
	// would tell what is inside.
	const removed = await endSpareCopy(
		owner.userId,
		item._id,
		await tradedCopies(owner.userId, ctx.session),
		{
			event: "used",
			ref: { id: ctx.gameEventId, type: "GameEvent" },
			via: "in-game",
		},
		ctx.session
	);
	if (!removed) {
		const present = await InventoryItemModel.exists({
			itemId: item._id,
			userId: owner.userId,
			"wrap.by": owner.userId,
		}).session(ctx.session);
		if (present) {
			ctx.reject(ITEM_WRAPPED, wrappedMessage("used"));
		}
		ctx.reject(
			"NOT_OWNED",
			`You do not have any ${pluralName(plainText(item.name))}.`
		);
	}
	ctx.budget("itemsDestroyed", 1);
	// Kept with the event: what the use gives, or its refund, has it too.
	const from = madeFrom([removed]);
	if (from.heldUntil || from.noResale) {
		ctx.audit({ ...from });
	}
	return from;
}

/** The items a used consumable grants through the API (none for most). */
async function consumeGrants(
	ctx: EventCtx,
	owner: { steamId: string; userId: ObjectId },
	fn: string,
	{
		from,
		giftapult,
		name,
	}: { from: MadeFrom; giftapult: GiftapultShot | null; name: string }
): Promise<GrantedItem[]> {
	if (fn === "Item_StackOfChests" || fn === "Item_BasketOfEggs") {
		return await grantToServer(ctx, owner, fn, name, from);
	}
	if (fn === MVM_TOUR_TICKET_FUNCTION) {
		return await grantTourTicketBonus(ctx, owner, from);
	}
	if (giftapult) {
		return await fireGiftapult(ctx, owner, name, giftapult, from);
	}
	return [];
}

/* ------------------------------- undelivered ------------------------------- */

/** Pre-transaction check: the consume must come from the same install. */
export function undeliveredPlausibility(
	ctx: PlausibilityCtx,
	payload: unknown
): void {
	const id = (payload as { consumeEventId?: string }).consumeEventId ?? "";
	const parsed = parseEventId(id);
	if (!parsed || parsed.installId !== ctx.install.installId) {
		throw new GameRejection("CONSUME_NOT_FOUND", "Unknown consume event");
	}
}

export async function applyUndelivered(
	ctx: EventCtx,
	payload: StoreConsumeUndeliveredPayload
): Promise<{ inventoryId: string; item: StoreItemRef }> {
	const owner = ownerOf(ctx);
	const parsed = parseEventId(payload.consumeEventId);
	if (!parsed || parsed.installId !== ctx.install.installId) {
		ctx.reject("CONSUME_NOT_FOUND", "Unknown consume event");
	}
	const consume = await GameEventModel.findOne(
		{ installId: parsed.installId, seq: parsed.seq },
		{ appliedAt: 1, extra: 1, result: 1, status: 1, steamId: 1, type: 1 },
		{ session: ctx.session }
	).lean<{
		appliedAt?: Date;
		extra?: MadeFrom;
		result?: StoreConsumeResult;
		status: string;
		steamId: string | null;
		type: string;
	}>();
	if (
		consume?.type !== "store.consume" ||
		consume.status !== "applied" ||
		consume.steamId !== owner.steamId ||
		!consume.result
	) {
		ctx.reject("CONSUME_NOT_FOUND", "Unknown consume event");
	}
	if (consume.result.serverSide || consume.result.fizzled) {
		ctx.reject("NOT_REFUNDABLE", "This consumable cannot be refunded");
	}
	const appliedAt = consume.appliedAt?.getTime() ?? 0;
	if (
		ctx.occurredAt.getTime() - appliedAt >
		UNDELIVERED_WINDOW_SECONDS * 1000
	) {
		ctx.reject("REFUND_WINDOW_EXPIRED", "Too late to refund this consumable");
	}
	const already = await GameStoreRefundModel.exists({
		consumeEventId: payload.consumeEventId,
	}).session(ctx.session);
	if (already) {
		ctx.reject("ALREADY_REFUNDED", "This consumable was already refunded");
	}
	// A Piñata that did not hang gives no loot; one that gave some stays spent.
	await unhangPinata(ctx, payload.consumeEventId);
	if (consume.result.item.function === SHOWDOWN_FUNCTION) {
		await closeShowdown(ctx, parsed);
	}
	const { itemId } = consume.result.item;
	const [inventoryId] = await grantItems(owner, itemId, 1, ctx.session, {
		cause: {
			origin: "refund",
			ref: { id: ctx.gameEventId, type: "GameEvent" },
		},
		heldUntil: consume.extra?.heldUntil,
		noResale: consume.extra?.noResale,
	});
	if (!inventoryId) {
		throw new Error("refund: nothing granted");
	}
	await GameStoreRefundModel.create(
		[
			{
				consumeEventId: payload.consumeEventId,
				inventoryId,
				itemId,
				reason: payload.reason,
				refundEventId: ctx.eventId,
				serverId: ctx.server._id,
				steamId: owner.steamId,
				userId: owner.userId as ObjectId,
			},
		],
		{ session: ctx.session }
	);
	// A refunded Halloween spell (#1681) is not on any more.
	await uncastSpell(ctx, owner, payload.consumeEventId);
	ctx.touch(owner.steamId, "inventory");
	return { inventoryId: String(inventoryId), item: consume.result.item };
}
