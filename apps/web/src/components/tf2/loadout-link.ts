// A TF2 loadout as a link: everything the builder shows, written into the
// address so a copied link opens the same merc for anyone, signed in or not.
// Items go by TF2 definition index, with paint (p, the can's RED colour),
// style (s), skin (k), wear (w), unusual effect (u, TF2's id), killstreak
// tier (t) and sheen (h, TF2's id); the team the merc is shown in rides along
// when it is BLU.
//
//   /loadout?tab=tf2&c=soldier&primary=18-k3-w2&cosmetic1=378-pb8383b-u13&team=blu

import { killstreakFor } from "@hype/contracts/tf2-creations/loadout-item";
import { WEARS } from "@hype/contracts/tf2-items/skin";
import {
	isTeamId,
	isTfClass,
	type TeamId,
	type TfClass,
	UNUSUAL_EFFECT_IDS,
	type UnusualEffectId,
} from "@hype/tf-stage";

import {
	COSMETIC_SLOTS,
	crownedKit,
	isWeaponSlot,
	type Kit,
	type KitItem,
	SLOT_IDS,
	type SlotId,
	type WeaponSlot,
} from "./loadout-kit";
import { canColor } from "./paints";

export interface LoadoutLink {
	cls: TfClass;
	/** The effect of an older link, from before each item had its own; it is
	 * here only while no cosmetic in the kit can carry it. */
	effect: UnusualEffectId | "";
	/** The weapon slot in the merc's hands. */
	held: WeaponSlot;
	/** Null while the class still wears what it walked in with. */
	kit: Kit | null;
	name: string;
	/** The team he is shown in; RED when left out. A view of the loadout,
	 * not part of it: a saved loadout keeps no team. */
	team?: TeamId;
}

export const MAX_LOADOUT_NAME = 60;
/** The class the builder opens on when the address names none. */
export const DEFAULT_CLASS: TfClass = "soldier";

const PICK =
	/^(\d{1,7})(?:-p([0-9a-f]{6}))?(?:-s(\d{1,2}))?(?:-k(\d{1,6}))?(?:-w(\d))?(?:-u([1-9]\d{0,4}))?(?:-t([1-3]))?(?:-h([1-7]))?$/;
/** Every key a loadout writes; anything else in the address is not ours. */
const KEYS = [
	"c",
	...SLOT_IDS,
	"bare",
	"held",
	"effect",
	"name",
	"team",
] as const;

function writePick(pick: KitItem): string {
	const part = (key: string, value: number | string | undefined) =>
		value === undefined ? "" : `-${key}${value}`;
	return [
		pick.defindex,
		part("p", pick.paint?.toString(16).padStart(6, "0")),
		part("s", pick.style),
		part("k", pick.skin),
		part("w", pick.wear),
		part("u", pick.unusual),
		part("t", pick.killstreak),
		part("h", pick.sheen),
	].join("");
}

/** A pick's killstreak and sheen, as far as its slot can have them. */
function readKillstreak(
	slot: SlotId,
	tier: string | undefined,
	sheen: string | undefined
): Pick<KitItem, "killstreak" | "sheen"> {
	return tier && isWeaponSlot(slot)
		? killstreakFor(slot, {
				killstreak: Number(tier),
				...(sheen ? { sheen: Number(sheen) } : {}),
			})
		: {};
}

function readPick(slot: SlotId, text: string | null): KitItem | undefined {
	const match = text ? PICK.exec(text) : null;
	if (!match) {
		return;
	}
	const [, defindex, paint, style, skin, wearText, unusual, tier, sheen] =
		match;
	const wear = WEARS.find((step) => String(step) === wearText);
	return {
		defindex: Number(defindex),
		...(paint ? { paint: canColor(Number.parseInt(paint, 16)) } : {}),
		...(style ? { style: Number(style) } : {}),
		...(skin ? { skin: Number(skin) } : {}),
		...(wear ? { wear } : {}),
		...(unusual ? { unusual: Number(unusual) } : {}),
		...readKillstreak(slot, tier, sheen),
	};
}

function setLoadout(query: URLSearchParams, loadout: LoadoutLink): void {
	query.set("c", loadout.cls);
	for (const slot of SLOT_IDS) {
		const pick = loadout.kit?.[slot];
		if (pick) {
			query.set(slot, writePick(pick));
		}
	}
	if (loadout.kit && Object.keys(loadout.kit).length === 0) {
		query.set("bare", "1");
	}
	if (loadout.held !== "primary") {
		query.set("held", loadout.held);
	}
	if (loadout.effect) {
		query.set("effect", loadout.effect);
	}
	if (loadout.name) {
		query.set("name", loadout.name);
	}
	if (loadout.team === "blu") {
		query.set("team", loadout.team);
	}
}

/**
 * The query string of a loadout, without the question mark. `search` is the
 * address it joins: what that holds beside a loadout (the page's `tab`)
 * stays, and comes first.
 */
export function writeLoadout(loadout: LoadoutLink, search = ""): string {
	const query = new URLSearchParams(search);
	for (const key of KEYS) {
		query.delete(key);
	}
	setLoadout(query, loadout);
	return query.toString();
}

/** A kit and the effect beside it, with the effect on the hat if there is
 * a hat to put it on. */
export function placeEffect(
	kit: Kit,
	effect: UnusualEffectId | ""
): Pick<LoadoutLink, "effect"> & { kit: Kit } {
	const hatted = COSMETIC_SLOTS.some((slot) => kit[slot]);
	return { effect: hatted ? "" : effect, kit: crownedKit(kit, effect) };
}

/** The loadout a query string holds, or null when it names no class.
 * Anything it leaves out, or writes wrongly, falls back to the default. */
export function readLoadout(search: string): LoadoutLink | null {
	const query = new URLSearchParams(search);
	const cls = query.get("c") ?? "";
	if (!isTfClass(cls)) {
		return null;
	}
	const kit: Kit = {};
	for (const slot of SLOT_IDS) {
		const pick = readPick(slot, query.get(slot));
		if (pick) {
			kit[slot] = pick;
		}
	}
	const named = Object.keys(kit).length > 0 || query.get("bare") === "1";
	const held = query.get("held") ?? "";
	const oldEffect = query.get("effect");
	const effect = UNUSUAL_EFFECT_IDS.find((id) => id === oldEffect) ?? "";
	const team = query.get("team") ?? "";
	return {
		cls,
		...(named ? placeEffect(kit, effect) : { effect, kit: null }),
		held: isWeaponSlot(held) ? held : "primary",
		name: (query.get("name") ?? "").slice(0, MAX_LOADOUT_NAME),
		...(isTeamId(team) && team !== "red" ? { team } : {}),
	};
}

/** The loadout in a pasted link: a whole address (this site's /loadout,
 * /studio/film or the old /sfm, on any host) or just its query string. Null
 * when it holds none. */
export function readPastedLoadout(text: string): LoadoutLink | null {
	const pasted = text.trim();
	if (!pasted) {
		return null;
	}
	if (!pasted.includes("?")) {
		return readLoadout(pasted);
	}
	try {
		return readLoadout(new URL(pasted, "https://titan.tf").search);
	} catch {
		return null;
	}
}

/** Studio's film tab with this loadout on the merc: the one way every place
 * that shows a loadout (the builder, a shared link, a list) offers to film
 * it. */
export function filmHref(loadout: LoadoutLink): string {
	return `/studio/film?${writeLoadout(loadout)}`;
}
