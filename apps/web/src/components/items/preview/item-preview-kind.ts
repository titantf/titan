// Which preview an item gets, the one rule for every place that shows one:
// the hover card, the shop dialog, the inventory inspect window and the
// market item page. Pure (no React), so every kind is tested on its own
// (item-preview-kind.test.ts). A kind without a preview shows its normal
// picture and no Preview button.
import { isAfkSprite, isAfkSpriteItemType } from "@hype/contracts/afk-sprites";
import { BACKBLING_ITEM_TYPE, backblingOf } from "@hype/contracts/backblings";
import { itemEffectOf } from "@hype/contracts/item-effects";
import type { ItemPaint } from "@hype/contracts/item-paint";
import { itemTypeExplanation } from "@hype/contracts/item-schema";
import { MINI_HAT_FUNCTION_FORMAT } from "@hype/contracts/mini-hat-names";
import { isMiniHatType } from "@hype/contracts/mini-hat-type";
import { PET_EGG_ITEM_TYPE } from "@hype/contracts/pets";
import { isTitleItemType } from "@hype/contracts/player-titles";
import { robotHeadLookOf } from "@hype/contracts/robot-heads";
import { isSiteLookType, siteItemOfFunction } from "@hype/contracts/site-items";
import { itemKindOf } from "@hype/contracts/staff-item-kinds";
import { TAUNT_ITEM_TYPE } from "@hype/contracts/taunt-type";

import { isSoundItemType, itemSound } from "@/lib/item-sounds";

import { effectItemOf } from "../effect-art";
import { isChatItem } from "./chat-lines";

/**
 * - `sound`: the sound player of every type that plays a sound in game, with
 *   the line of when it plays.
 * - `chat`: the chat box (dyes, name tags, divider, Dead and Spectator tags,
 *   join, join team and leave messages).
 * - `effect`: the other text items in their game spot (HUD Title, Death
 *   Card, Chat Bubble).
 * - `trail`: a merc running with the Trail item's sprite behind him, as
 *   titan-effects/trail.sp draws it.
 * - `emote`: a merc with the Emote's sprite over his head, as
 *   titan-effects/emote.sp shows it.
 * - `afk`: a merc with the AFK Sprite over his head, as
 *   titan-effects/afk_sprite.sp shows it.
 * - `title`: a player title above the viewer's character, at its own size
 *   (#1676), as titan-hud/overhead.sp draws it.
 * - `site`: a site look or a profile theme on the viewer's own player card,
 *   or the Wardrobe piece's clip.
 * - `unusual`: a copy with an effect (#1727) whose kind has none of the
 *   previews above: a building title over its building, else the item's picture,
 *   with the effect around it.
 * - `model`: a robot head as the game's own model, turning (#1718).
 * - `weapon`: a weapon kept in MvM in its class's hands, in 3D. Which weapon it
 *   is belongs to the copy, so only a copy with a serial has one.
 * - `taunt`: a custom taunt danced by its class, in 3D (#1696).
 * - `hat`: a mini hat on a pet or a building, in 3D (#1998).
 * - `egg`: a pet egg in its nest, in 3D (#2001).
 * - `back`: a Backbling on the back of a class, in 3D (#2021).
 * - `none`: the normal picture only.
 */
export type ItemPreviewKind =
	| "sound"
	| "chat"
	| "effect"
	| "trail"
	| "emote"
	| "afk"
	| "title"
	| "site"
	| "unusual"
	| "model"
	| "weapon"
	| "taunt"
	| "hat"
	| "egg"
	| "back"
	| "none";

export interface PreviewSubject {
	/** `name` with its colour codes, when it has any (#1534). */
	colouredName?: string;
	function?: string | null;
	/** The item's picture path: a trail's or emote's is its sprite. */
	image?: string | null;
	name: string;
	/** The paint on this copy of a name tag (#1357). */
	paint?: ItemPaint | null;
	/** The copy's serial, when the place shows one copy. */
	serial?: number | null;
	type?: string | null;
	/** The copy's Unusual effect. */
	unusual?: { id: number } | null;
}

/**
 * The end of a moving emote's material: 2704_3 is the moving 2704, whose
 * picture is 2704.gif.
 */
const MOVING_EMOTE = /^(\d+)_\d+$/;

const FILE_NAME = /([^/\\]+?)(?:\.[a-z0-9]+)?$/i;

const fileName = (path: string): string =>
	(FILE_NAME.exec(path.trim())?.[1] ?? "").toLowerCase();

/** Where each sprite's base texture is as a picture: the legacy store's folder, and our own art's. */
const SPRITE_PICTURES: Readonly<Record<string, readonly string[]>> = {
	Emote: ["images/items/emotes/", "art/items/emotes/"],
	Trail: ["images/items/trails/", "art/items/trails/"],
};

/** The emotes with art of their own (#1837): `art/items/emote-<function>.webp`. */
const EMOTE_PICTURE = /(?:^|\/)art\/items\/emote-([a-z]+)\.webp$/;

/**
 * The files of a Trail or an Emote of the Item Designer (#1630) are made from
 * the item's own picture: they end in the last 6 digits of the upload's id
 * (contracts/workshop-designer, soundFunctionName).
 */
const DESIGNED_SPRITE =
	/^(?:materials\/titan2\/content\/items\/trail\/)?ws_(?:[a-z0-9_]+_)?([0-9a-f]{6})(?:\.vmt)?$/i;
const UPLOADED_PICTURE = /\/uploads\/[0-9a-f]{26}([0-9a-f]{6})\.webp$/;

function designedSprite(type: string, fn: string, image: string): boolean {
	const made = DESIGNED_SPRITE.exec(fn)?.[1];
	return (
		(type === "Trail" || type === "Emote") &&
		made !== undefined &&
		UPLOADED_PICTURE.exec(image)?.[1] === made.toLowerCase()
	);
}

/**
 * The picture is the sprite the game draws only when it is the sprite's
 * base texture: in a sprite picture folder and with the material's name
 * (Trail: materials/.../trail/icloud.vmt and images/items/trails/icloud.png;
 * Emote: 1857 and images/items/emotes/1857.png, or 2704_3 and 2704.gif), or
 * the art the sprite was made from (EMOTE_PICTURE, designedSprite). Any other
 * picture is art, not the sprite, and gets no preview.
 */
export function spritePicture(item: PreviewSubject): boolean {
	const type = (item.type ?? "").trim();
	const fn = (item.function ?? "").trim();
	const image = (item.image ?? "").trim();
	if (designedSprite(type, fn, image)) {
		return true;
	}
	if (type === "Emote" && fn) {
		const own = EMOTE_PICTURE.exec(image)?.[1];
		if (own) {
			return own === fn.toLowerCase();
		}
	}
	const folders = Object.hasOwn(SPRITE_PICTURES, type)
		? SPRITE_PICTURES[type]
		: undefined;
	if (!(fn && folders?.some((folder) => image.includes(folder)))) {
		return false;
	}
	if (type === "Trail" && !fn.toLowerCase().endsWith(".vmt")) {
		return false;
	}
	const sprite = fileName(fn);
	const material =
		type === "Emote" ? sprite.replace(MOVING_EMOTE, "$1") : sprite;
	return material !== "" && material === fileName(image);
}

const ROBOT_HEAD_TYPE = "Robot Head";
/** The type of a weapon kept in MvM (#1348). */
const KEPT_WEAPON = "Custom Weapon";

/** Kinds that never get a preview, whatever their type says. */
const NO_PREVIEW_KINDS = new Set([
	"consumable",
	"chest",
	"giftCard",
	"expPack",
]);

export function itemPreviewKind(item: PreviewSubject): ItemPreviewKind {
	const kind = plainPreviewKind(item);
	return kind === "none" && item.unusual ? "unusual" : kind;
}

/** The preview of the types that are one of the game's models. */
function modelPreviewKind(
	item: PreviewSubject,
	type: string,
	fn: string
): ItemPreviewKind | null {
	if (type === BACKBLING_ITEM_TYPE) {
		return backblingOf(fn) ? "back" : "none";
	}
	if (type === ROBOT_HEAD_TYPE) {
		return robotHeadLookOf(item.image) ? "model" : "none";
	}
	return null;
}

/** The preview of a type that has exactly one kind; null for any other type. */
function ownPreviewKind(
	item: PreviewSubject,
	type: string,
	fn: string
): ItemPreviewKind | null {
	if (isSiteLookType(type)) {
		return siteItemOfFunction(fn) ? "site" : "none";
	}
	if (isAfkSpriteItemType(type)) {
		return isAfkSprite(fn) ? "afk" : "none";
	}
	if (isMiniHatType(type)) {
		return MINI_HAT_FUNCTION_FORMAT.test(fn) ? "hat" : "none";
	}
	const model = modelPreviewKind(item, type, fn);
	if (model) {
		return model;
	}
	if (type === KEPT_WEAPON) {
		return item.serial ? "weapon" : "none";
	}
	if (type === PET_EGG_ITEM_TYPE) {
		return "egg";
	}
	if (type === TAUNT_ITEM_TYPE) {
		return fn ? "taunt" : "none";
	}
	return null;
}

/** The preview of any copy of the item, with or without an effect. */
function plainPreviewKind(item: PreviewSubject): ItemPreviewKind {
	const type = (item.type ?? "").trim();
	const fn = (item.function ?? "").trim();
	const own = ownPreviewKind(item, type, fn);
	if (own) {
		return own;
	}
	if (NO_PREVIEW_KINDS.has(itemKindOf(type, fn))) {
		return "none";
	}
	if (itemSound(type, fn)) {
		return "sound";
	}
	const { colouredName, name, paint } = item;
	if (isChatItem({ colouredName, function: fn, name, paint, type })) {
		return "chat";
	}
	if (isTitleItemType(type)) {
		return "title";
	}
	if (effectItemOf({ fn, type })) {
		return "effect";
	}
	if (spritePicture(item)) {
		return type === "Trail" ? "trail" : "emote";
	}
	return "none";
}

/**
 * Whether an item of this type can get a preview at all, before its function
 * is known: a place reads the function from the catalog only then. An unknown
 * type may be anything.
 */
export function typeMayPreview(type: string | null | undefined): boolean {
	const t = (type ?? "").trim();
	return (
		!t ||
		isSoundItemType(t) ||
		isAfkSpriteItemType(t) ||
		t === KEPT_WEAPON ||
		t === TAUNT_ITEM_TYPE ||
		isMiniHatType(t) ||
		t === PET_EGG_ITEM_TYPE ||
		t === BACKBLING_ITEM_TYPE ||
		t === "Chat Dye" ||
		t === "Name Dye" ||
		t === "Trail" ||
		t === "Emote" ||
		isTitleItemType(t) ||
		isSiteLookType(t) ||
		t === ROBOT_HEAD_TYPE ||
		t.includes("Name Tag") ||
		itemEffectOf(t) !== null
	);
}

/** Whether the item gets a preview (and so a Preview button). */
export const hasItemPreview = (item: PreviewSubject): boolean =>
	itemPreviewKind(item) !== "none";

/**
 * When a sound item plays in game, by type, or by "<type>/<function>" for one
 * that does not work like the rest. Each `clause` is a part of the item's own
 * explanation (itemTypeExplanation), so the line never says more than that
 * does; the test checks it.
 */
export const SOUND_WHEN: Readonly<
	Record<string, { clause: string; lead: string }>
> = {
	"Battle Call": {
		clause: "Replaces your Battle Cry voice lines",
		lead: "",
	},
	"Charge Reaction": {
		clause: "when you charge in game",
		lead: "Plays",
	},
	"Death Cry": { clause: "when you die in game", lead: "Plays" },
	"Dispenser Theme": {
		clause: "from every dispenser you build, until the dispenser is gone",
		lead: "Loops",
	},
	"Entrance Theme": {
		clause: "for everyone on the server when you join in game",
		lead: "Plays",
	},
	"Medic Cry": { clause: "when you call for a medic in game", lead: "Plays" },
	"Mention Sound": {
		clause: "when somebody mentions you, in game and on titan.tf",
		lead: "Plays for you",
	},
	REM: {
		clause: "when your team wins a round",
		lead: "Can play as the round end music for everyone",
	},
	"Round Music": {
		clause:
			"for you while you fight in game: outside your spawn room, until you die or the round ends",
		lead: "Loops",
	},
	"Round Start Music": {
		clause: "for everyone on the server when a round starts in game",
		lead: "Can play",
	},
	"Say Sound": {
		clause: "type its word in the game chat",
		lead: "Plays for everyone on the server when you",
	},
	"Spawn Music": {
		clause: "while you are in your team's spawn room in game",
		lead: "Loops for you",
	},
	"Spray Sound": {
		clause: "in place of the spray can when you spray in game",
		lead: "Plays",
	},
	"Taunt Reaction": {
		clause:
			"with the taunt it is made for, the Shred Alert or the Disco Fever, in game",
		lead: "Plays",
	},
	"Taunt Reaction/143": {
		clause: "in a blast every time you taunt in game",
		lead: "Goes off",
	},
	"Ubercharge Reaction": {
		clause: "when you deploy an ÜberCharge in game",
		lead: "Plays",
	},
	"Upgrade Station Music": {
		clause: "while you are in an MvM upgrade station in game",
		lead: "Loops for you",
	},
};

/** "Plays when you die in game.", or null for an item without the line. */
export function soundWhen(
	type: string | null | undefined,
	fn?: string | null
): string | null {
	const t = (type ?? "").trim();
	const own = `${t}/${(fn ?? "").trim()}`;
	const key = Object.hasOwn(SOUND_WHEN, own) ? own : t;
	const when = Object.hasOwn(SOUND_WHEN, key) ? SOUND_WHEN[key] : undefined;
	if (!(when && itemTypeExplanation(t, fn)?.includes(when.clause))) {
		return null;
	}
	const text = when.lead ? `${when.lead} ${when.clause}` : when.clause;
	return `${text}.`;
}
