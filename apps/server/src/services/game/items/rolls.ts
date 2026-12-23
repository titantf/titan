// Random-from-favourites rolls of "Random Item" loadout slots, persisted in
// `GameLoadoutRoll` (one per user and `<preset>:<slot key>`) so the game's
// `loadout` section stays deterministic until the next roll. Rolled by game
// events (connect roll, `!refresh`, equip random, preset switch, favourite)
// and by the website (set a slot to random, favourite), which then raises the
// player's `loadout` rev so a game server in the middle of a session picks
// the roll up without a reconnect. The two name tag slots never show the same
// tag.
import { NAME_TAG_SLOT_KEY } from "@hype/contracts/name-tags";
import { TITLE_SLOT_KEY } from "@hype/contracts/player-titles";
import {
	GameLoadoutRollModel,
	InventoryItemModel,
	LoadoutSlotModel,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { randomInt } from "@hype/db/lib/fair";
import { withTransaction } from "@hype/db/lib/tx";
import { LOADOUT_SLOT_KEYS } from "@hype/game-contract";

import { logEvent } from "../../../lib/request-log";
import {
	collectableClauses,
	type Owner,
	oid,
	randomizeSlot,
} from "../../inventory";
import { NOT_WRAPPED } from "../../inventory/wrapped";
import type { EventCtx } from "../core/registry";
import { bumpRevs, revFromDate } from "../core/revs";
import type { ClientSession, GameProfile, ObjectId } from "../core/types";
import {
	activePreset,
	type ItemDefLike,
	itemRefOf,
	rollSlotId,
	slotKeyOfId,
	slotSpec,
} from "./common";

const SLOT_ORDER = new Map(LOADOUT_SLOT_KEYS.map((k, i) => [k, i]));
const bySlotOrder = (a: string, b: string) =>
	(SLOT_ORDER.get(a) ?? 0) - (SLOT_ORDER.get(b) ?? 0);

/** What a roll records about where it came from (a game event or the website). */
export type RollCtx = Pick<EventCtx, "eventId" | "occurredAt" | "session">;

/** `GameLoadoutRoll.eventId` of a roll the website made. */
export const WEBSITE_ROLL = "website";

type RollOwner = Owner & { userId: ObjectId };

const rollOwnerOf = (o: Owner): RollOwner => ({
	steamId: o.steamId,
	userId: oid(o.userId),
});

interface Candidate {
	inventoryId: ObjectId;
	item: ItemDefLike;
}

/**
 * The favourites of `userId` a random slot may show: never a collectable tier
 * (#821; `poolFor` matches it for the website) and never a wrapped present
 * (#1351). Read once per roll: a reroll fills up to 30 slots, and a read per
 * kind of item kept the player waiting 3 s (#1467).
 */
async function rollableFavourites(
	userId: ObjectId,
	session: ClientSession
): Promise<Candidate[]> {
	const rows = await InventoryItemModel.find(
		{ favourite: true, userId, ...NOT_WRAPPED },
		{ itemId: 1 },
		{ session }
	)
		.sort({ _id: 1 })
		.lean();
	const items = await StoreItemModel.find(
		{
			$nor: collectableClauses(),
			_id: { $in: [...new Set(rows.map((r) => String(r.itemId)))] },
		},
		{ legacyId: 1, type: 1 },
		{ session }
	).lean<ItemDefLike[]>();
	const itemById = new Map(items.map((item) => [String(item._id), item]));
	return rows.flatMap((row) => {
		const item = itemById.get(String(row.itemId));
		return item ? [{ inventoryId: row._id, item }] : [];
	});
}

/** Those whose item type contains `category` (legacy roll pool). */
const poolOf = (favourites: readonly Candidate[], category: string) =>
	favourites.filter((c) => c.item.type?.includes(category));

/**
 * Slot keys of a preset that are set to "random" (legacy item_id 0). Never
 * the title: a title is only worn when picked (#945), so a stray random title
 * row is skipped rather than rolled.
 */
async function randomSlotKeys(
	userId: ObjectId,
	preset: number,
	session: ClientSession
): Promise<string[]> {
	const rows = await LoadoutSlotModel.find(
		{ itemId: null, preset, userId },
		{ slot: 1 },
		{ session }
	).lean();
	return rows
		.map((r) => slotKeyOfId(r.slot))
		.filter((k): k is string => k !== null && k !== TITLE_SLOT_KEY)
		.sort(bySlotOrder);
}

/** Whether a stored roll still points at an owned favourite row. */
async function validRolls(
	userId: ObjectId,
	preset: number,
	session: ClientSession
): Promise<Set<string>> {
	const rolls = await GameLoadoutRollModel.find(
		{ slot: { $regex: `^${preset}:` }, userId },
		{ inventoryId: 1, slot: 1 },
		{ session }
	).lean();
	const ids = rolls.map((r) => r.inventoryId).filter(Boolean);
	const alive = new Set(
		(
			await InventoryItemModel.find(
				{ _id: { $in: ids }, favourite: true, userId, ...NOT_WRAPPED },
				{ _id: 1 },
				{ session }
			).lean()
		).map((r) => String(r._id))
	);
	return new Set(
		rolls
			.filter((r) => r.inventoryId && alive.has(String(r.inventoryId)))
			.map((r) => r.slot)
	);
}

/**
 * Roll the random slots of a preset with the fair RNG and persist each choice
 * (`GameLoadoutRoll`, one per user and `<preset>:<slot>`), so the `loadout`
 * section stays deterministic until the next roll. Rolls of slots that are no
 * longer random are removed. Returns slot key → itemRef ("" = no favourite).
 */
export async function rollRandomSlots(
	ctx: RollCtx,
	owner: Owner & { userId: ObjectId },
	preset: number,
	opts: { missingOnly?: boolean; only?: readonly string[] } = {}
): Promise<Record<string, string>> {
	const { session } = ctx;
	const randomKeys = await randomSlotKeys(owner.userId, preset, session);
	await GameLoadoutRollModel.deleteMany(
		{
			slot: {
				$in: LOADOUT_SLOT_KEYS.filter((k) => !randomKeys.includes(k)).map((k) =>
					rollSlotId(preset, k)
				),
			},
			userId: owner.userId,
		},
		{ session }
	);
	let keys = opts.only
		? randomKeys.filter((k) => opts.only?.includes(k))
		: randomKeys;
	if (opts.missingOnly) {
		const valid = await validRolls(owner.userId, preset, session);
		keys = keys.filter((k) => !valid.has(rollSlotId(preset, k)));
	}
	const rolled: Record<string, string> = {};
	if (keys.length === 0) {
		return rolled;
	}
	const favourites = await rollableFavourites(owner.userId, session);
	const rolledItems = new Map<string, string | null>();
	const picks: { inventoryId: ObjectId | null; key: string }[] = [];
	for (const key of keys) {
		const pool = poolOf(favourites, slotSpec(key)?.category ?? "");
		// The two name tag slots never show the same tag.
		// biome-ignore lint/performance/noAwaitInLoops: reads for the two name tag slots only, inside one transaction
		const partner = await partnerTagItem(
			owner.userId,
			preset,
			key,
			rolledItems,
			session
		);
		const choices = partner
			? pool.filter((c) => String(c.item._id) !== partner)
			: pool;
		const pick =
			choices.length > 0 ? choices[randomInt(0, choices.length)] : null;
		rolled[key] = pick ? itemRefOf(pick.item) : "";
		rolledItems.set(key, pick ? String(pick.item._id) : null);
		picks.push({ inventoryId: pick?.inventoryId ?? null, key });
	}
	await GameLoadoutRollModel.bulkWrite(
		picks.map(({ inventoryId, key }) => {
			const slot = { slot: rollSlotId(preset, key), userId: owner.userId };
			return {
				updateOne: {
					filter: slot,
					update: {
						$set: {
							eventId: ctx.eventId,
							inventoryId,
							itemRef: rolled[key],
							rolledAt: ctx.occurredAt,
							steamId: owner.steamId,
						},
						$setOnInsert: slot,
					},
					upsert: true,
				},
			};
		}),
		{ session }
	);
	return rolled;
}

/** The snapshot key of the other name tag slot, or null for any other slot. */
function partnerKeyOf(key: string): string | null {
	if (key === NAME_TAG_SLOT_KEY.front) {
		return NAME_TAG_SLOT_KEY.back;
	}
	return key === NAME_TAG_SLOT_KEY.back ? NAME_TAG_SLOT_KEY.front : null;
}

/**
 * StoreItem id the other name tag slot of `key` shows in `preset`: rolled in
 * this pass, equipped, or its persisted roll. Null for other slots or when
 * the partner shows nothing.
 */
async function partnerTagItem(
	userId: ObjectId,
	preset: number,
	key: string,
	rolledNow: ReadonlyMap<string, string | null>,
	session: ClientSession
): Promise<string | null> {
	const partner = partnerKeyOf(key);
	const spec = partner ? slotSpec(partner) : null;
	if (!(partner && spec)) {
		return null;
	}
	const now = rolledNow.get(partner);
	if (now !== undefined) {
		return now;
	}
	const row = await LoadoutSlotModel.findOne(
		{ preset, slot: spec.id, userId },
		{ itemId: 1 },
		{ session }
	).lean();
	if (!row) {
		return null;
	}
	if (row.itemId) {
		return String(row.itemId);
	}
	const roll = await GameLoadoutRollModel.findOne(
		{ slot: rollSlotId(preset, partner), userId },
		{ inventoryId: 1 },
		{ session }
	).lean();
	if (!roll?.inventoryId) {
		return null;
	}
	const inv = await InventoryItemModel.findOne(
		{ _id: roll.inventoryId, userId, ...NOT_WRAPPED },
		{ itemId: 1 },
		{ session }
	).lean();
	return inv ? String(inv.itemId) : null;
}

/**
 * After a tag is equipped into one name tag slot, a "random" partner slot
 * whose roll shows that same tag rolls again (one tag is never shown twice).
 */
export async function rerollPartnerOnClash(
	ctx: RollCtx,
	owner: Owner & { userId: ObjectId },
	preset: number,
	key: string,
	itemId: string
): Promise<void> {
	const partner = partnerKeyOf(key);
	const spec = partner ? slotSpec(partner) : null;
	if (!(partner && spec)) {
		return;
	}
	const random = await LoadoutSlotModel.exists({
		itemId: null,
		preset,
		slot: spec.id,
		userId: owner.userId,
	}).session(ctx.session);
	if (!random) {
		return;
	}
	const shown = await partnerTagItem(
		owner.userId,
		preset,
		key,
		new Map(),
		ctx.session
	);
	if (shown === itemId) {
		await rollRandomSlots(ctx, owner, preset, { only: [partner] });
	}
}

export async function dropRoll(
	userId: ObjectId,
	preset: number,
	key: string,
	session: ClientSession
) {
	await GameLoadoutRollModel.deleteOne(
		{ slot: rollSlotId(preset, key), userId },
		{ session }
	);
}

/** Fill the random slots of the active preset that have no usable roll (favourites changed). */
export function fillRandomSlots(
	ctx: RollCtx,
	owner: RollOwner,
	profile: Pick<GameProfile, "gameSettings"> | null | undefined
): Promise<Record<string, string>> {
	return rollRandomSlots(ctx, owner, activePreset(profile), {
		missingOnly: true,
	});
}

/**
 * The website changed the player's loadout or favourites: game servers re-read
 * the `loadout` section at once (the rev watcher does too, this does not wait
 * for it). A failed bump is logged, never fails the request.
 */
async function touchLoadout(steamId: string, at: Date): Promise<void> {
	await bumpRevs(steamId, ["loadout"], revFromDate(at)).catch(
		(error: unknown) => {
			logEvent("warn", { action: "inventory.loadout.rev_bump_failed" }, error);
		}
	);
}

/**
 * Website "Random Item": set the slot to random and roll it in the same
 * transaction, so the slot is filled in game without a reconnect.
 */
export async function randomizeAndRoll(
	web: Owner,
	preset: number,
	slot: number
): Promise<void> {
	const owner = rollOwnerOf(web);
	const key = slotKeyOfId(slot);
	const at = new Date();
	await withTransaction(async (session) => {
		await randomizeSlot(owner, preset, slot, session);
		if (key) {
			await rollRandomSlots(
				{ eventId: WEBSITE_ROLL, occurredAt: at, session },
				owner,
				preset,
				{ only: [key] }
			);
		}
	});
	await touchLoadout(owner.steamId, at);
}

/**
 * Website favourite change (already committed): random slots of the active
 * preset without a usable roll roll again. A failure is logged and never
 * fails the favourite; the next connect rolls anyway.
 */
export async function fillRandomSlotsFromWebsite(web: Owner): Promise<void> {
	const owner = rollOwnerOf(web);
	const at = new Date();
	try {
		const rolled = await withTransaction(async (session) => {
			const profile = await ProfileModel.findOne(
				{ userId: owner.userId },
				{ gameSettings: 1 },
				{ session }
			).lean();
			return fillRandomSlots(
				{ eventId: WEBSITE_ROLL, occurredAt: at, session },
				owner,
				profile
			);
		});
		if (Object.keys(rolled).length > 0) {
			await touchLoadout(owner.steamId, at);
		}
	} catch (error) {
		logEvent("warn", { action: "inventory.loadout.fill_failed" }, error);
	}
}
