// A TF2 loadout as a link: everything the builder shows, written into the
// address so a copied link opens the same merc for anyone, signed in or not.
// Items go by TF2 definition index, with paint and style.
//
//   /loadout?tab=tf2&c=soldier&primary=18&cosmetic1=378-pb8383b

import type { ItemPick, TfClass, UnusualEffectId } from "@hype/tf-stage";
import { isTfClass, UNUSUAL_EFFECT_IDS } from "@hype/tf-stage";
import type { Kit, WeaponSlot } from "./loadout-kit";
import { isWeaponSlot, SLOT_IDS } from "./loadout-kit";

export interface LoadoutLink {
	cls: TfClass;
	effect: UnusualEffectId | "";
	/** The weapon slot in the merc's hands. */
	held: WeaponSlot;
	/** Null while the class still wears what it walked in with. */
	kit: Kit | null;
	name: string;
}

export const MAX_LOADOUT_NAME = 60;
/** The class the builder opens on when the address names none. */
export const DEFAULT_CLASS: TfClass = "soldier";

const PICK =
	/^(?<defindex>\d{1,7})(?:-p(?<paint>[0-9a-f]{6}))?(?:-s(?<style>\d{1,2}))?$/u;
/** Every key a loadout writes; anything else in the address is not ours. */
const KEYS = ["c", ...SLOT_IDS, "bare", "held", "effect", "name"] as const;

function writePick(pick: ItemPick): string {
	const paint =
		pick.paint === undefined
			? ""
			: `-p${pick.paint.toString(16).padStart(6, "0")}`;
	const style = pick.style === undefined ? "" : `-s${pick.style}`;
	return `${pick.defindex}${paint}${style}`;
}

function readPick(text: string | null): ItemPick | undefined {
	const match = text ? PICK.exec(text) : null;
	if (!match) {
		return;
	}
	const [, defindex, paint, style] = match;
	return {
		defindex: Number(defindex),
		...(paint ? { paint: Number.parseInt(paint, 16) } : {}),
		...(style ? { style: Number(style) } : {}),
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
		const pick = readPick(query.get(slot));
		if (pick) {
			kit[slot] = pick;
		}
	}
	const named = Object.keys(kit).length > 0 || query.get("bare") === "1";
	const held = query.get("held") ?? "";
	const effect = query.get("effect");
	return {
		cls,
		effect: UNUSUAL_EFFECT_IDS.find((id) => id === effect) ?? "",
		held: isWeaponSlot(held) ? held : "primary",
		kit: named ? kit : null,
		name: (query.get("name") ?? "").slice(0, MAX_LOADOUT_NAME),
	};
}

/** The loadout in a pasted link: a whole address (this site's /loadout or
 * /sfm, on any host) or just its query string. Null when it holds none. */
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

/** Easy SFM with this loadout on the merc: the one way every place that
 * shows a loadout (the builder, a shared link, a list) offers to film it. */
export function filmHref(loadout: LoadoutLink): string {
	return `/sfm?${writeLoadout(loadout)}`;
}
