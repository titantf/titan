// Pure helpers of the flair wrappers (no React, no DOM): which art to draw for
// a loadout, the class names of each item, and the viewer rule of "Show other
// players' flair". Tested in flair-model.test.ts.
import type { FlairKind, FlairLoadout } from "@hype/contracts/flair-catalog";
import {
	cleanLoadout,
	FLAIR_KINDS,
	findFlairItem,
} from "@hype/contracts/flair-catalog";

import { safeSteamId } from "./flair-owner";

// The owner attribute and the viewer rule live in flair-owner.ts (no catalog
// import), so the root layout's <FlairViewerStyle> stays light.
export { othersOffRule, ownerAttr, safeSteamId } from "./flair-owner";

/** Where a wrapper is drawn: lists move only on hover; the profile plays. */
export type FlairContext = "list" | "profile";

/** A loadout from an API row, cleaned; null when nothing is worn. */
export function wornFlair(
	raw: FlairLoadout | null | undefined
): FlairLoadout | null {
	const loadout = cleanLoadout(raw);
	return FLAIR_KINDS.some((kind) => loadout[kind] !== undefined)
		? loadout
		: null;
}

/** The id worn in `kind`, if it is a known item of that kind. */
export function wornId(
	loadout: FlairLoadout | null | undefined,
	kind: FlairKind
): string | undefined {
	const id = loadout?.[kind];
	return id && findFlairItem(id)?.kind === kind ? id : undefined;
}

/** True when the item in that slot animates. */
export const isAnimated = (id: string | undefined): boolean =>
	Boolean(id && findFlairItem(id)?.animated);

/**
 * CSS modifier of an item: the id without its kind prefix
 * ("frame-ember" -> "ember", "name-mono" -> "mono").
 */
export function flairSlug(id: string): string {
	const dash = id.indexOf("-");
	return dash === -1 ? id : id.slice(dash + 1);
}

/** Class of a name style on the name text ("" when none). */
export function nameStyleClass(id: string | undefined): string {
	if (!id) {
		return "";
	}
	return `flair-name flair-name--${flairSlug(id)}${isAnimated(id) ? " flair-anim" : ""}`;
}

/** Class of a nameplate strip ("" when none). */
export function nameplateClass(id: string | undefined): string {
	if (!id) {
		return "";
	}
	return `flair-plate flair-plate--${flairSlug(id)}${isAnimated(id) ? " flair-anim" : ""}`;
}

/** Class of a profile banner layer ("" when none). */
export function bannerClass(id: string | undefined): string {
	if (!id) {
		return "";
	}
	return `flair-banner flair-banner--${flairSlug(id)}${isAnimated(id) ? " flair-anim" : ""}`;
}

/** Whether flair of `owner` is drawn for `viewer` (same rule as the CSS). */
export function drawsFlair(
	owner: string | null | undefined,
	viewer: string | null | undefined,
	showOthers: boolean
): boolean {
	if (showOthers) {
		return true;
	}
	const me = safeSteamId(viewer);
	return me !== "" && me === safeSteamId(owner);
}

/**
 * The loadout the Settings preview shows while a tile is hovered or focused:
 * the worn loadout with that one kind swapped (null takes it off).
 */
export function tryOn(
	equipped: FlairLoadout,
	trying: { kind: FlairKind; id: string | null } | undefined
): FlairLoadout {
	if (!trying) {
		return equipped;
	}
	return cleanLoadout({ ...equipped, [trying.kind]: trying.id ?? undefined });
}
