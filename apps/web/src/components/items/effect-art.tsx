// The picture of a text item (@hype/contracts/item-effects): a gravestone, a
// death card, a title plate, a sign, a tag or a callout with the item's own
// text on it in its own colour (text-prop-art.tsx, #1497). No uploaded image
// per item, so a new text item needs no art. A blank item (its owner writes
// the text) says so.
import type { HeadLook } from "@hype/contracts/bounty-head";
import { parseEffectFunction } from "@hype/contracts/item-effect-functions";
import {
	type ItemEffectSpec,
	itemEffectOf,
} from "@hype/contracts/item-effects";

import { TextPropArt, textPropOf } from "./text-prop-art";

/** The colour of the words when only the item's name is known. */
const PLAIN = "#ffffff";
/** "Gravestone Message: Snack Break" */
const NAMED = /^([^:]+): (.+)$/;

export interface EffectItem {
	/** Item function (`#RRGGBB|text`); the shop and market send it as `effect`. */
	fn: string | null | undefined;
	/** A Bounty Head copy (#52): drawn as the head itself. */
	head?: HeadLook | null;
	type: string | null | undefined;
}

export interface ParsedEffectItem {
	color: string;
	spec: ItemEffectSpec;
	/** "" for a blank item. */
	text: string;
}

/** The type and checked text of a text item, or null for any other item. */
export function effectItemOf(item: EffectItem): ParsedEffectItem | null {
	const spec = itemEffectOf(item.type);
	if (!spec) {
		return null;
	}
	const parsed = parseEffectFunction(spec, item.fn);
	if (!parsed.ok) {
		return null;
	}
	return { color: parsed.value.color, spec, text: parsed.value.text };
}

/**
 * What a text shows on the picture. A template reads with a name in it, as in
 * the game: "Heavy is here" ("You is here" is not English).
 */
export function shownText(text: string): string {
	return text.replaceAll("{name}", "Heavy").replaceAll("{team}", "BLU");
}

/** A text item's own picture in a 128 unit frame, or null for other items. */
export function EffectItemArt({
	item,
	quality,
}: {
	item: EffectItem;
	/** The rarity: a Gravestone Message has a stone for each. */
	quality?: string | null;
}) {
	const effect = effectItemOf(item);
	const prop = effect ? textPropOf(effect.spec.type, quality) : null;
	if (!(effect && prop)) {
		return null;
	}
	return (
		<TextPropArt
			color={effect.color}
			label={shownText(effect.text) || `${effect.spec.label}, your own text`}
			prop={prop}
			text={shownText(effect.text)}
		/>
	);
}

/**
 * A text item known only by its name, "Death Card: I Was Typing" (a list that
 * does not send the item's function): the same prop with the name on it.
 * Null for every other name.
 */
export function namedEffectArt(name: string, quality?: string | null) {
	const [, type, words] = NAMED.exec(name) ?? [];
	const spec = words ? itemEffectOf(type) : null;
	const prop = spec ? textPropOf(spec.type, quality) : null;
	return prop && words ? (
		<TextPropArt color={PLAIN} label={name} prop={prop} text={words} />
	) : null;
}
