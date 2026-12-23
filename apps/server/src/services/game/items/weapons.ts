// `items.weapon.keep` (#1348): a player picked up a weapon an MvM robot, giant
// robot or Legend dropped (titan-robotweapons, titan-legends). The weapon
// becomes a real inventory copy:
// - the definition is one StoreItem per kept weapon name, found by its
//   `weaponKey` `<source>:<defindex>:<title>` and made on the first keep
//   (type KEPT_WEAPON_ITEM_TYPE, untradable, unmarketable, not giftable);
// - the copy carries the weapon exactly as it dropped as its per-copy
//   `weapon` (KeptWeapon), so two copies of one name keep their own stats;
//   a robot's or giant's weapon also keeps how worn it was (#1599; wear after
//   that is ./weapon-wear.ts), a Legend's weapon never wears;
// - it is a game drop: item history and drops feed with origin `drop`, and
//   one found-items entry (method `drop`) in the event transaction, seen in
//   game when the player is here (the plugin prints the chat line from the
//   result), otherwise waiting for the website or the next join.
import type { ItemQuality } from "@hype/contracts/items";
import { WEAPON_DURABILITY } from "@hype/contracts/weapon-wear";
import { StoreItemModel } from "@hype/db";
import {
	itemsWeaponKeep,
	KEPT_WEAPON_ITEM_TYPE,
	type KeptWeapon,
	type KeptWeaponSource,
} from "@hype/game-contract";

import { itemRefs } from "../../inventory/found";
import { createCopies } from "../../inventory/item-gateway";
import { invalidateItemCaches } from "../../inventory/staff-items/audit";
import { addGameFound, type GameFound, recordGameFound } from "../core/found";
import { causeServer } from "../core/item-cause";
import { registerEvent } from "../core/registry";
import type { ClientSession, ObjectId } from "../core/types";
import { ownerOf } from "./common";
import { keptWeaponPicture } from "./weapon-picture";

type QualityBySource = Readonly<Record<KeptWeaponSource, ItemQuality>>;

/** Rarity of a kept weapon by where it came from. */
export const KEPT_WEAPON_QUALITY: QualityBySource = {
	giant: "Epic",
	legend: "Legendary",
	robot: "Uncommon",
};

const SOURCE_NAMES: Readonly<Record<KeptWeaponSource, string>> = {
	giant: "a giant robot",
	legend: "a Legend",
	robot: "a robot",
};

/** TFClassType 1..9. */
const CLASS_NAMES = [
	"",
	"Scout",
	"Sniper",
	"Soldier",
	"Demoman",
	"Medic",
	"Heavy",
	"Pyro",
	"Spy",
	"Engineer",
] as const;

const SLOT_NAMES = ["primary", "secondary", "melee"] as const;

/** The definition key of a kept weapon. */
export const keptWeaponKey = (weapon: KeptWeapon): string =>
	`${weapon.source}:${weapon.defindex}:${weapon.title}`;

/** "Heavy primary weapon, kept from a giant robot in Mann vs. Machine." */
export function keptWeaponDescription(weapon: KeptWeapon): string {
	const cls = CLASS_NAMES[weapon.classType] ?? "";
	const slot = SLOT_NAMES[weapon.slot] ?? "";
	const what = [cls, slot, "weapon"].filter(Boolean).join(" ");
	const from = SOURCE_NAMES[weapon.source];
	const head = `${what.charAt(0).toUpperCase()}${what.slice(1)}`;
	return `${head}, kept from ${from} in Mann vs. Machine.`;
}

interface KeptWeaponDef {
	_id: ObjectId;
	image?: string;
	name: string;
	quality: string;
}

const DEF_FIELDS = { _id: 1, image: 1, name: 1, quality: 1 };

/**
 * The definition of a kept weapon, made on its first keep, in the event
 * transaction (an aborted event leaves no definition behind). Two first
 * keeps of one weapon racing on the unique key conflict as transactions: the
 * loser re-runs and finds the winner's definition. One made while its picture
 * could not be read gets it on a later keep.
 */
export async function ensureKeptWeaponDef(
	weapon: KeptWeapon,
	session: ClientSession
): Promise<KeptWeaponDef> {
	const key = keptWeaponKey(weapon);
	const existing = await StoreItemModel.findOne(
		// `$type` as in the partial unique index, so the query can use it.
		{ weaponKey: { $eq: key, $type: "string" } },
		DEF_FIELDS,
		{ session }
	).lean<KeptWeaponDef>();
	if (existing?.image) {
		return existing;
	}
	const image = await keptWeaponPicture(weapon);
	if (existing) {
		if (image) {
			await StoreItemModel.updateOne(
				{ _id: existing._id },
				{ $set: { image } },
				{ session }
			);
			invalidateItemCaches();
		}
		return existing;
	}
	const [doc] = await StoreItemModel.create(
		[
			{
				description: keptWeaponDescription(weapon),
				image,
				isGiftable: false,
				isMarketable: false,
				isTradable: false,
				name: weapon.title,
				price: 0,
				quality: KEPT_WEAPON_QUALITY[weapon.source],
				type: KEPT_WEAPON_ITEM_TYPE,
				weaponKey: key,
			},
		],
		{ session }
	);
	if (!doc) {
		throw new Error(`kept weapon definition ${key} was not created`);
	}
	invalidateItemCaches();
	return { _id: doc._id, name: doc.name, quality: doc.quality };
}

/**
 * The wear a copy is stored with: what the plugin sent, held to its source's
 * maximum. Nothing sent, or a weapon that never wears: nothing stored, which
 * reads as full (or as no wear at all). Never 0: a worn out weapon breaks in
 * game, it is not picked up.
 */
function storedWear(
	weapon: KeptWeapon
): Pick<KeptWeapon, "durability" | "maxDurability"> {
	const fresh = WEAPON_DURABILITY[weapon.source];
	if (!fresh || weapon.maxDurability === 0) {
		return {};
	}
	const max = Math.min(weapon.maxDurability ?? fresh, fresh);
	return {
		...(weapon.durability === undefined
			? {}
			: { durability: Math.min(Math.max(weapon.durability, 1), max) }),
		...(weapon.maxDurability === undefined ? {} : { maxDurability: max }),
	};
}

/** The weapon as stored on the copy: the payload's fields, its wear held to range. */
const storedWeapon = (weapon: KeptWeapon): KeptWeapon => ({
	attrs: weapon.attrs.map((attr) => ({ id: attr.id, value: attr.value })),
	classType: weapon.classType,
	defindex: weapon.defindex,
	entityClass: weapon.entityClass,
	...(weapon.scale === undefined ? {} : { scale: weapon.scale }),
	slot: weapon.slot,
	source: weapon.source,
	title: weapon.title,
	...storedWear(weapon),
});

export function registerWeaponEvents(): void {
	registerEvent(itemsWeaponKeep, async (ctx, payload, session) => {
		const owner = ownerOf(ctx);
		const weapon = storedWeapon(payload);
		const def = await ensureKeptWeaponDef(weapon, session);
		const [ids] = await createCopies(
			[{ itemId: def._id, owner, quantity: 1, weapon }],
			{
				activity: `kept-weapon-${weapon.source}`,
				origin: "drop",
				ref: { id: ctx.gameEventId, type: "GameEvent" },
				server: await causeServer(ctx),
			},
			session
		);
		const inventoryId = ids?.[0];
		if (!inventoryId) {
			return ctx.reject("INTERNAL", "Kept weapon copy was not created");
		}
		ctx.budget("itemsOut", 1);
		const found: GameFound[] = [];
		addGameFound(found, { method: "drop" }, itemRefs([inventoryId], def._id));
		await recordGameFound(ctx, owner, found);
		ctx.touch(owner.steamId, "inventory");
		ctx.audit({
			inventoryId: String(inventoryId),
			keptWeapon: keptWeaponKey(weapon),
		});
		return {
			inventoryId: String(inventoryId),
			name: def.name,
			quality: def.quality,
		};
	});
}
