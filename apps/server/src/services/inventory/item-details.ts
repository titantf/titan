// What a player can do with one copy and what this copy is (#1651): the
// details block of the item page, the item window and the hover card. Every
// yes and no asks the rule the action itself asks, so the two never differ.
import { artOfItem } from "@hype/contracts/art-pieces";
import {
	blueprintMakes,
	blueprintOfItem,
} from "@hype/contracts/blueprint-items";
import { crateText } from "@hype/contracts/card-crate";
import { CHEMISTRY_RULES } from "@hype/contracts/chemistry-rules";
import type {
	ItemDetails,
	ItemRoll,
	ItemUse,
	ItemUseKind,
	ItemWeapon,
} from "@hype/contracts/item-details";
import type { ItemHold } from "@hype/contracts/item-hold";
import { paintName } from "@hype/contracts/item-paint";
import { isKeepsakeItem } from "@hype/contracts/item-schema";
import type { ItemSource } from "@hype/contracts/item-source";
import { tf2Stat, tf2StatRange } from "@hype/contracts/stats/item-stats";
import { unusualView } from "@hype/contracts/unusual-effect-list";
import { WEAPON_KITS } from "@hype/contracts/weapon-kits";
import { weaponClassOf, weaponSlotLabel } from "@hype/contracts/weapon-loadout";
import { weaponWear } from "@hype/contracts/weapon-wear";
import {
	BankItemModel,
	InventoryItemModel,
	ItemHistoryModel,
	MarketListingModel,
	StoreItemModel,
} from "@hype/db";
import {
	KEPT_WEAPON_ITEM_TYPE,
	type KeptWeaponRoll,
} from "@hype/game-contract";

import { isAllowedTarget } from "../chemistry/targets";
import { cardSeriesOf, seasonOf } from "../item-catalog/view";
import { copyHold, loadOwnerHold } from "../market/item-hold";
import {
	giftBlockReason,
	marketBlockReason,
	moveBlockReason,
} from "../market/tradable";
import { isBroken } from "./broken";
import {
	cardSetSize,
	isSellable,
	type StoreItemLike,
	toItemDefView,
} from "./catalog";
import { COLLECTION_SECTIONS, inCollectionBook } from "./collection-sections";
import {
	type ItemTagRead,
	type PaintRead,
	paintView,
	type StrangeRead,
	strangeView,
	type TitleSizeRead,
	tagText,
	titleSizeView,
	type WeaponRead,
} from "./copy-marks";
import { sourceOfCopy } from "./found/known-source";
import type { HistoryViewer } from "./history-players";
import { weaponStats } from "./item-stats";
import { shownLevelXp } from "./item-xp";
import { notDeletableMessage } from "./keepsakes";
import { shownLevel } from "./levels";
import { type StoredFrom, weaponFrom } from "./weapon-from";
import { type HeldWeapon, heldStats, weaponBody } from "./weapon-held";
import { isWorn } from "./worn-now";

/** The fields of a kept weapon the details are read from. */
interface StoredWeapon extends HeldWeapon, WeaponRead {
	/** Where it dropped (#1652); weapons kept before that have none. */
	from?: StoredFrom | null;
	/** Of a weapon with random stats (#1838). */
	rolls?: readonly KeptWeaponRoll[] | null;
	slot: number;
}

/** The fields of a copy the details are read from, wherever the copy is. */
export interface DetailsCopy {
	_id?: unknown;
	customName?: ItemTagRead | null;
	customText?: ItemTagRead | null;
	favourite?: boolean | null;
	heldUntil?: Date | null;
	level?: unknown;
	levelXp?: unknown;
	noResale?: boolean | null;
	/** 0: it cost nothing, so the shop pays nothing for it. */
	paidPrice?: number | null;
	paint?: PaintRead | null;
	strange?: StrangeRead | null;
	titleSize?: TitleSizeRead | null;
	unusual?: number | null;
	userId?: unknown;
	weapon?: StoredWeapon | null;
	wrap?: unknown;
}

const COPY_FIELDS = [
	"customName",
	"customText",
	"favourite",
	"heldUntil",
	"level",
	"levelXp",
	"noResale",
	"paidPrice",
	"paint",
	"strange",
	"titleSize",
	"unusual",
	"userId",
	"weapon",
	"wrap",
] as const;

const BROKEN = "Broken: nothing can be done with it.";
const FAVOURITE = "Favourite: unfavourite it first.";
const EQUIPPED = "Equipped: unequip it first.";

/** What a favourite or an equipped copy is kept from. */
const FAVOURITE_BLOCKS: readonly ItemUseKind[] = [
	"trade",
	"gift",
	"market",
	"shop",
	"delete",
];
const EQUIPPED_BLOCKS: readonly ItemUseKind[] = ["trade", "gift"];

/** How the item is crafted with, or null when nothing takes it. */
function craftNote(def: StoreItemLike): string | null {
	const series = cardSeriesOf(def.legacyId);
	if (series) {
		return `One of every card in ${series.title} makes a Supply Crate with ${crateText(cardSetSize(series))}.`;
	}
	// Kept weapons only: Titan's own swords are in the old catalog.
	if (def.type === KEPT_WEAPON_ITEM_TYPE && typeof def.legacyId !== "number") {
		const { reinforce, repair } = WEAPON_KITS;
		return `With its blueprint, ${repair.craftedFrom} custom weapons make a ${repair.type}, ${reinforce.craftedFrom} a ${reinforce.type}.`;
	}
	const blueprint =
		typeof def.legacyId === "number" ? blueprintOfItem(def.legacyId) : null;
	if (blueprint) {
		return `With ${blueprint.weapons} custom weapons it makes ${blueprintMakes(blueprint)}.`;
	}
	const art = artOfItem(def.legacyId);
	if (art?.piece) {
		return `One of each of its nine pieces makes the artwork ${art.artwork.name}.`;
	}
	return isAllowedTarget(def)
		? `${CHEMISTRY_RULES.copiesNeeded.Holy} copies in a Chemistry Set make a crafted one.`
		: null;
}

/** The rules of the item itself, the same for every copy and every viewer. */
export function defUses(def: StoreItemLike): ItemUse[] {
	const refusable = (kind: ItemUseKind, note: string | null): ItemUse => ({
		allowed: note === null,
		kind,
		note,
	});
	const craft = craftNote(def);
	return [
		refusable("trade", moveBlockReason(def, "trade")),
		refusable("gift", giftBlockReason(def)),
		refusable("market", marketBlockReason(def)),
		refusable("shop", isSellable(def) ? null : "The shop does not buy it."),
		{
			allowed: craft !== null,
			kind: "craft",
			note: craft ?? "No recipe uses it.",
		},
		refusable("delete", isKeepsakeItem(def) ? notDeletableMessage(def) : null),
	];
}

/** What a copy on hold (#483) cannot be used for. */
const HOLD_BLOCKS: readonly ItemUseKind[] = ["gift", "market", "trade"];

/** What only the owner of a copy is told, read for them by the caller. */
export interface OwnState {
	/** What the owner did to get it, when its records say so (#1963). */
	earned?: ItemSource | null;
	hold: ItemHold | null;
	/** It is in a loadout now, in any preset (./worn-now.ts). */
	worn: boolean;
}

/** Why the copy itself is kept from this now, or null. */
function copyNote(
	copy: DetailsCopy,
	kind: ItemUseKind,
	{ hold, worn }: OwnState
): string | null {
	if (copy.favourite && FAVOURITE_BLOCKS.includes(kind)) {
		return FAVOURITE;
	}
	if (worn && EQUIPPED_BLOCKS.includes(kind)) {
		return EQUIPPED;
	}
	return hold && HOLD_BLOCKS.includes(kind) ? hold.text : null;
}

/** The rolled stats of a weapon and how good each one is in its range (#1838). */
function rollsOf({ attrs, rolls }: StoredWeapon): ItemRoll[] {
	const values = new Map(
		(attrs ?? []).map((attr) => [Number(attr.id), Number(attr.value)])
	);
	return (rolls ?? []).flatMap(({ best, id, quality, special, worst }) => {
		const line = tf2Stat(id, values.get(id) ?? Number.NaN);
		return line
			? [
					{
						...line,
						quality,
						range: tf2StatRange(id, worst, best)?.numbers ?? null,
						special: special === true,
					},
				]
			: [];
	});
}

function weaponDetails(weapon: DetailsCopy["weapon"]): ItemWeapon | null {
	if (!weapon) {
		return null;
	}
	const cls = weaponClassOf(weapon.classType)?.name;
	const slot = weaponSlotLabel(weapon.slot);
	const rolls = rollsOf(weapon);
	return {
		body: weaponBody(weapon),
		classType: weapon.classType,
		defindex: weapon.defindex ?? null,
		fits: cls ? `${cls} ${slot.toLowerCase()}` : slot,
		held: heldStats(weapon),
		...(rolls.length > 0 ? { rolls } : {}),
		slot: weapon.slot,
		source: weapon.source,
		stats: weaponStats(weapon),
		tier: weapon.tier ?? "base",
	};
}

/** The details of one copy without the names of where it dropped. */
function plainDetails(
	def: StoreItemLike,
	copy: DetailsCopy | null,
	viewer: HistoryViewer | null,
	own: OwnState
): ItemDetails {
	const view = toItemDefView(def);
	const mine =
		copy !== null &&
		viewer !== null &&
		String(viewer.id) === String(copy.userId);
	const uses = copy === null ? [] : defUses(def);
	const broken = copy !== null && isBroken(copy);
	const paint = paintView(copy?.paint);
	return {
		collection: inCollectionBook(def)
			? (COLLECTION_SECTIONS.find((section) => section.pick(view, def))
					?.title ?? null)
			: null,
		hold: mine ? own.hold : null,
		customName: tagText(copy?.customName),
		customText: tagText(copy?.customText),
		...(mine && own.earned ? { earned: own.earned } : {}),
		level: shownLevel(copy?.level, def.type),
		levelXp: shownLevelXp(copy, def),
		paint: paint ? paintName(paint) : null,
		season: seasonOf(def.legacyId),
		strange: strangeView(copy?.strange),
		titleSize: titleSizeView(copy?.titleSize)?.percent ?? null,
		unusual: unusualView(copy?.unusual)?.name ?? null,
		uses: uses.map((use) => {
			if (broken) {
				return { ...use, allowed: false, note: BROKEN };
			}
			if ((copy?.noResale || copy?.paidPrice === 0) && use.kind === "shop") {
				return { ...use, allowed: false, note: "The shop does not buy it." };
			}
			const note = mine && use.allowed ? copyNote(copy, use.kind, own) : null;
			return note === null ? use : { ...use, allowed: false, note };
		}),
		weapon: weaponDetails(copy?.weapon),
		wear: copy?.weapon ? weaponWear(copy.weapon) : null,
	};
}

/**
 * The details of one copy for one viewer. Null for a wrapped present: they
 * would tell what is inside. `copy` is null once it is used up or destroyed.
 * Only its owner is told that a copy is their favourite, equipped or on hold
 * (`own`: what the caller read for the owner).
 */
export async function itemDetails(
	def: StoreItemLike,
	copy: DetailsCopy | null,
	viewer: HistoryViewer | null,
	own: OwnState = { hold: null, worn: false }
): Promise<ItemDetails | null> {
	if (copy?.wrap) {
		return null;
	}
	const details = plainDetails(def, copy, viewer, own);
	const from = await weaponFrom(copy?.weapon?.from);
	return from && details.weapon
		? { ...details, weapon: { ...details.weapon, from } }
		: details;
}

/** The copy of a serial where its history says it is now, or null. */
async function copyOfSerial(
	serial: number,
	location: string
): Promise<DetailsCopy | null> {
	if (location === "inventory") {
		return await InventoryItemModel.findOne(
			{ serial },
			Object.fromEntries(COPY_FIELDS.map((field) => [field, 1]))
		).lean<DetailsCopy | null>();
	}
	if (location === "bank") {
		return await BankItemModel.findOne({ deleted: false, serial })
			.select({
				customName: 1,
				customText: 1,
				level: 1,
				levelXp: 1,
				noResale: 1,
				paidPrice: 1,
				paint: 1,
				strange: 1,
				titleSize: 1,
				unusual: 1,
				weapon: 1,
				wrap: 1,
			})
			.lean<DetailsCopy | null>();
	}
	if (location === "market") {
		const listing = await MarketListingModel.findOne(
			{ "snapshot.serial": serial, status: "active" },
			{ snapshot: 1 }
		).lean<{ snapshot?: DetailsCopy | null } | null>();
		if (!listing) {
			return null;
		}
		const { customName, customText, level, levelXp, paint } =
			listing.snapshot ?? {};
		const { noResale, paidPrice, strange, titleSize, unusual, weapon, wrap } =
			listing.snapshot ?? {};
		return {
			customName,
			customText,
			level,
			levelXp,
			noResale,
			paidPrice,
			paint,
			strange,
			titleSize,
			unusual,
			weapon,
			wrap,
		};
	}
	return null;
}

/** The details of the copy with this serial, given where its history has it. */
export async function detailsOfCopy(
	serial: number,
	at: { itemId: unknown; location: string },
	viewer: HistoryViewer | null
): Promise<ItemDetails | null> {
	const [def, copy] = await Promise.all([
		StoreItemModel.findById(at.itemId).lean<StoreItemLike | null>(),
		copyOfSerial(serial, at.location),
	]);
	if (!def) {
		return null;
	}
	if (!(copy && viewer && String(viewer.id) === String(copy.userId))) {
		return itemDetails(def, copy, viewer);
	}
	const [earned, ownerHold, worn] = await Promise.all([
		sourceOfCopy(copy._id, viewer.id),
		loadOwnerHold(viewer.id),
		isWorn({ _id: copy._id, itemId: String(at.itemId), userId: viewer.id }),
	]);
	return itemDetails(def, copy, viewer, {
		earned,
		hold: copyHold(ownerHold, copy),
		worn,
	});
}

/** The hover card's read: the details alone. Undefined for an unknown serial. */
export async function detailsOfSerial(
	serial: number,
	viewer: HistoryViewer | null
): Promise<ItemDetails | null | undefined> {
	const last = await ItemHistoryModel.findOne(
		{ serial },
		{ itemId: 1, location: 1 }
	)
		.sort({ seq: -1 })
		.lean<{ itemId: unknown; location: string } | null>();
	return last ? await detailsOfCopy(serial, last, viewer) : undefined;
}
