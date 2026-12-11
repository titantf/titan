/**
 * The text kinds of the Item Designer (Prefix Divider, Hud Title, Join,
 * Join Team and Leave Message, Death Card, Spectator Tag, *DEAD* Tag): one
 * line of plain text in one colour of the game's palette. The rules are the
 * game's own, not a copy: the limits, placeholders and Prefix Divider
 * symbols of `./item-effects`, the palette and word filter of
 * `./item-text-rules`, the checks of `./item-effect-functions`. The designer
 * runs them while the player types and the server runs them again when a
 * submission is saved. This file ties a designer kind to its game type and
 * words the problems for the designer.
 */
import type { EffectTextProblem } from "./item-effect-functions";
import { effectTextMessage, effectTextProblem } from "./item-effect-functions";
import { ITEM_EFFECTS } from "./item-effects";
import { paletteColor } from "./item-text-rules";
import type { DesignerKind } from "./workshop-designer-kinds";

/* --------------------------------- colour --------------------------------- */

const LEADING_HASH = /^#/u;

/**
 * The colour of a text kind as the designer keeps it (6 lower-case hex
 * digits, no `#`) when it is one of the game's palette, else null. Any case,
 * with or without `#`, is read.
 */
export function textKindColor(raw: string | null | undefined): string | null {
	const hex = paletteColor(`#${(raw ?? "").trim().replace(LEADING_HASH, "")}`);
	return hex ? hex.slice(1).toLowerCase() : null;
}

/* -------------------------------- validation ------------------------------- */

export type TextProblem = EffectTextProblem;

/**
 * Why `text` cannot be the line of this text kind, or null when it is fine
 * (the game's `effectTextProblem`). `text` is taken as typed: callers
 * normalise it first (`normalizeItemText`).
 */
export function textProblem(
	kind: DesignerKind,
	text: string
): TextProblem | null {
	return kind.text ? effectTextProblem(kind.text, text) : null;
}

const PLACEHOLDER_NAMES = ["name", "team"] as const;

/** `{team}` in a Join Message: a placeholder this kind does not fill. */
function strayPlaceholder(kind: DesignerKind, text: string): string | null {
	const allowed: readonly string[] = kind.text?.placeholders ?? [];
	return (
		PLACEHOLDER_NAMES.find(
			(name) => !allowed.includes(name) && text.includes(`{${name}}`)
		) ?? null
	);
}

/** The problem in plain words, for the designer and the API error. */
export function textProblemText(
	kind: DesignerKind,
	problem: TextProblem,
	text = ""
): string {
	const spec = kind.text;
	if (!spec) {
		return "";
	}
	const stray = problem === "markup" ? strayPlaceholder(kind, text) : null;
	if (stray) {
		const owners = ITEM_EFFECTS.filter((s) =>
			(s.placeholders as readonly string[]).includes(stray)
		).map((s) => s.label);
		return owners.length > 0
			? `{${stray}} works only in a ${owners.join(" or ")}.`
			: `A ${spec.label} cannot hold {${stray}}.`;
	}
	return effectTextMessage(spec, problem);
}
