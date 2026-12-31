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
import { collectableClauses, type Owner, oid } from "../../inventory";
import { serverPresetsOf } from "../../inventory/loadout-servers";
import { readPresets, shownLayers } from "../../inventory/presets/list";
import { NOT_WRAPPED } from "../../inventory/wrapped";
import type { EventCtx } from "../core/registry";
import { bumpRevs, revFromDate } from "../core/revs";
import type { ClientSession, ObjectId } from "../core/types";
import { type AutoShuffle, entryOf, readAutoShuffle } from "./auto-shuffle";
import {
	activePreset,
	type ItemDefLike,
	itemRefOf,
	type PresetProfile,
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

export const rollOwnerOf = (o: Owner): RollOwner => ({
	steamId: o.steamId,
	userId: oid(o.userId),
});

interface Candidate {
	favourite: boolean;
	inventoryId: ObjectId;
	item: ItemDefLike;
}

/**
 * The favourites of `userId` a random slot may show, or with `owned` one copy
 * of everything they own too: never a collectable tier (#821; `poolFor` matches
 * it for the website) and never a wrapped present (#1351). Read once per roll: a
 * reroll fills up to 30 slots, and a read per kind of item kept the player
 * waiting 3 s (#1467).
 */
async function rollableItems(
	userId: ObjectId,
	owned: boolean,
	session: ClientSession
): Promise<Candidate[]> {
	const copies = await InventoryItemModel.find(
		{ ...(owned ? {} : { favourite: true }), userId, ...NOT_WRAPPED },
		{ favourite: 1, itemId: 1 },
		{ session }
	)
		.sort({ _id: 1 })
		.lean();
	const seen = new Set<string>();
	const rows = copies.filter(({ favourite, itemId }) => {
		const again = seen.has(String(itemId));
		seen.add(String(itemId));
		return favourite || !again;
	});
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
		return item
			? [{ favourite: Boolean(row.favourite), inventoryId: row._id, item }]
			: [];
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

/** Whether a stored roll still points at an owned row, and at a favourite where it must. */
async function validRolls(
	userId: ObjectId,
	preset: number,
	ownedKeys: ReadonlySet<string>,
	session: ClientSession
): Promise<Set<string>> {
	const rolls = await GameLoadoutRollModel.find(
		{ slot: { $regex: `^${preset}:` }, userId },
		{ inventoryId: 1, slot: 1 },
		{ session }
	).lean();
	const ids = rolls.map((r) => r.inventoryId).filter(Boolean);
	const alive = new Map(
		(
			await InventoryItemModel.find(
				{ _id: { $in: ids }, userId, ...NOT_WRAPPED },
				{ favourite: 1 },
				{ session }
			).lean()
		).map((r) => [String(r._id), Boolean(r.favourite)])
	);
	const owned = new Set([...ownedKeys].map((key) => rollSlotId(preset, key)));
	return new Set(
		rolls
			.filter((r) => {
				const favourite = alive.get(String(r.inventoryId));
				return favourite || (favourite === false && owned.has(r.slot));
			})
			.map((r) => r.slot)
	);
}

/** The slots that roll from everything the player owns: never a "Random Item" slot. */
const ownedKeysOf = (
	auto: AutoShuffle | null,
	pickedRandom: readonly string[]
): Set<string> =>
	new Set(
		auto?.from === "owned"
			? [...auto.keys].filter((key) => !pickedRandom.includes(key))
			: []
	);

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
	const pickedRandom = await randomSlotKeys(owner.userId, preset, session);
	const auto = await readAutoShuffle(owner.userId, preset, session);
	const randomKeys = [
		...new Set([...pickedRandom, ...(auto?.keys ?? [])]),
	].sort(bySlotOrder);
	const ownedKeys = ownedKeysOf(auto, pickedRandom);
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
		const valid = await validRolls(owner.userId, preset, ownedKeys, session);
		keys = keys.filter((k) => !valid.has(rollSlotId(preset, k)));
	}
	const rolled: Record<string, string> = {};
	if (keys.length === 0) {
		return rolled;
	}
	const items = await rollableItems(owner.userId, ownedKeys.size > 0, session);
	const favourites = items.filter((c) => c.favourite);
	const rolledItems = new Map<string, string | null>();
	const picks: { inventoryId: ObjectId | null; key: string }[] = [];
	for (const key of keys) {
		const pool = poolOf(
			ownedKeys.has(key) ? items : favourites,
			slotSpec(key)?.category ?? ""
		);
		// The two name tag slots never show the same tag.
		// biome-ignore lint/performance/noAwaitInLoops: reads for the two name tag slots only, inside one transaction
		const partner = await partnerTagItem(
			owner.userId,
			preset,
			key,
			{
				rolledNow: rolledItems,
				shuffled: auto?.keys.has(partnerKeyOf(key) ?? "") ?? false,
			},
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

/** `rollRandomSlots` for all the game shows of a preset: its classes too (#2024). */
export async function rollPreset(
	ctx: RollCtx,
	owner: RollOwner,
	preset: number,
	opts: { missingOnly?: boolean } = {}
): Promise<Record<string, string>> {
	const entry = entryOf(await readPresets(owner.userId, ctx.session), preset);
	const rolled = await rollRandomSlots(ctx, owner, preset, opts);
	for (const layer of entry ? shownLayers(entry) : []) {
		if (layer !== preset) {
			// biome-ignore lint/performance/noAwaitInLoops: one transaction, one class after the other
			await rollRandomSlots(ctx, owner, layer, opts);
		}
	}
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
 * this pass, equipped, or its persisted roll, which goes first in a slot that
 * shuffles by itself; its pick shows again once that roll ended. Null for other
 * slots or when the partner shows nothing.
 */
export async function partnerTagItem(
	userId: ObjectId,
	preset: number,
	key: string,
	{
		rolledNow,
		shuffled,
	}: { rolledNow: ReadonlyMap<string, string | null>; shuffled: boolean },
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
	if (!(row || shuffled)) {
		return null;
	}
	if (row?.itemId && !shuffled) {
		return String(row.itemId);
	}
	const roll = await GameLoadoutRollModel.findOne(
		{ slot: rollSlotId(preset, partner), userId },
		{ inventoryId: 1 },
		{ session }
	).lean();
	if (!roll?.inventoryId) {
		return row?.itemId ? String(row.itemId) : null;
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
	const auto = await readAutoShuffle(owner.userId, preset, ctx.session);
	const shuffled = auto?.keys.has(partner) ?? false;
	if (!(random || shuffled)) {
		return;
	}
	const shown = await partnerTagItem(
		owner.userId,
		preset,
		key,
		{ rolledNow: new Map(), shuffled },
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

/**
 * A shuffled slot goes before the pick of a class, so a change saved for that
 * class ends the roll: the player sees it until the next shuffle (#4287).
 */
export async function dropShuffled(
	userId: ObjectId,
	preset: number,
	layer: number,
	key: string,
	session: ClientSession
): Promise<void> {
	if (layer === preset) {
		return;
	}
	const auto = await readAutoShuffle(userId, preset, session);
	if (auto?.keys.has(key)) {
		await dropRoll(userId, preset, key, session);
	}
}

/** Fill the random slots of the preset in use on `server` that have no usable roll (favourites changed). */
export function fillRandomSlots(
	ctx: RollCtx,
	owner: RollOwner,
	profile: PresetProfile,
	server: { _id: unknown }
): Promise<Record<string, string>> {
	return rollPreset(ctx, owner, activePreset(profile, server), {
		missingOnly: true,
	});
}

/**
 * The website changed the player's loadout or favourites: game servers re-read
 * the `loadout` section at once (the rev watcher does too, this does not wait
 * for it). A failed bump is logged, never fails the request.
 */
export async function touchLoadout(steamId: string, at: Date): Promise<void> {
	await bumpRevs(steamId, ["loadout"], revFromDate(at)).catch(
		(error: unknown) => {
			logEvent("warn", { action: "inventory.loadout.rev_bump_failed" }, error);
		}
	);
}

/**
 * Website favourite change (already committed): random slots of the current
 * preset, and of those tied to a server (#169), without a usable roll roll
 * again. A failure is logged and never fails the favourite; the next connect
 * rolls anyway.
 */
export async function fillRandomSlotsFromWebsite(web: Owner): Promise<void> {
	const owner = rollOwnerOf(web);
	const at = new Date();
	try {
		const rolled = await withTransaction(async (session) => {
			const profile = await ProfileModel.findOne(
				{ userId: owner.userId },
				{ gameSettings: 1, serverPresets: 1 },
				{ session }
			).lean();
			const presets = new Set([
				activePreset(profile),
				...Object.values(serverPresetsOf(profile) ?? {}),
			]);
			let slots = 0;
			for (const preset of presets) {
				// biome-ignore lint/performance/noAwaitInLoops: one transaction, one preset after the other
				const filled = await rollPreset(
					{ eventId: WEBSITE_ROLL, occurredAt: at, session },
					owner,
					preset,
					{ missingOnly: true }
				);
				slots += Object.keys(filled).length;
			}
			return slots;
		});
		if (rolled > 0) {
			await touchLoadout(owner.steamId, at);
		}
	} catch (error) {
		logEvent("warn", { action: "inventory.loadout.fill_failed" }, error);
	}
}
