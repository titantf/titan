// Checks of the text item types (item-effects.ts): a type's text, an item's
// function string (`#RRGGBB|<text>`) and the function the game receives. The
// server runs these on every equip, every player text and every loadout
// snapshot; the web runs the same checks before it sends a text.
import {
	DIVIDER_SYMBOLS,
	type ItemEffectSpec,
	itemEffectOf,
} from "./item-effects";
import {
	itemTextColor,
	normalizeItemText,
	PLAIN_TEXT_MESSAGES,
	type PlainTextProblem,
	plainTextProblem,
} from "./item-text-rules";
import { stockSoundFunction } from "./stock-sounds";

export type EffectTextProblem =
	| PlainTextProblem
	| "symbols"
	| "missing-name"
	| "missing-team";

const DIVIDER_SET = new Set<string>(DIVIDER_SYMBOLS);

/** White: the colour of a function with an empty colour part. */
export const DEFAULT_EFFECT_COLOR = "#FFFFFF";

/** The first problem of an effect text, or null when it may be shown. */
export function effectTextProblem(
	spec: ItemEffectSpec,
	text: string
): EffectTextProblem | null {
	if (spec.kind === "divider") {
		const symbols = Array.from(text);
		if (symbols.length === 0) {
			return "empty";
		}
		if (symbols.length > spec.maxLength) {
			return "too-long";
		}
		return symbols.every((s) => DIVIDER_SET.has(s)) ? null : "symbols";
	}
	const plain = plainTextProblem(text, {
		allowPlaceholders: spec.placeholders,
		maxLength: spec.maxLength,
	});
	if (plain) {
		return plain;
	}
	if (text !== text.normalize("NFC")) {
		return "control";
	}
	for (const placeholder of spec.required) {
		if (!text.includes(`{${placeholder}}`)) {
			return placeholder === "name" ? "missing-name" : "missing-team";
		}
	}
	return null;
}

/** What a player reads for an effect text problem. */
export function effectTextMessage(
	spec: ItemEffectSpec,
	problem: EffectTextProblem
): string {
	if (problem === "too-long") {
		return spec.kind === "divider"
			? `Use 1 to ${spec.maxLength} symbols.`
			: `Use at most ${spec.maxLength} characters.`;
	}
	if (problem === "symbols") {
		return `Use only these symbols: ${DIVIDER_SYMBOLS.join(" ")}`;
	}
	if (problem === "missing-name") {
		return "Put {name} where your name goes.";
	}
	if (problem === "missing-team") {
		return "Put {team} where the team goes.";
	}
	return PLAIN_TEXT_MESSAGES[problem];
}

export interface ItemEffectValue {
	/** `#RRGGBB` from the palette. */
	color: string;
	/** Empty for a blank item (its owner writes the text). */
	text: string;
}

export type ParsedEffect =
	| { ok: true; value: ItemEffectValue }
	| { ok: false; problem: EffectTextProblem | "format" | "color" };

/** Parse and check an item function (`#RRGGBB|<text>`) of an effect type. */
export function parseEffectFunction(
	spec: ItemEffectSpec,
	fn: string | null | undefined
): ParsedEffect {
	const raw = fn ?? "";
	const bar = raw.indexOf("|");
	if (bar < 0) {
		return { ok: false, problem: "format" };
	}
	const colorPart = raw.slice(0, bar);
	const color =
		colorPart === "" ? DEFAULT_EFFECT_COLOR : itemTextColor(colorPart);
	if (!color) {
		return { ok: false, problem: "color" };
	}
	const text = raw.slice(bar + 1);
	if (text === "") {
		return spec.personal
			? { ok: true, value: { color, text: "" } }
			: { ok: false, problem: "empty" };
	}
	const problem = effectTextProblem(spec, text);
	return problem
		? { ok: false, problem }
		: { ok: true, value: { color, text } };
}

export const composeEffectFunction = (value: ItemEffectValue): string =>
	`${value.color}|${value.text}`;

/** Whether an item's function may be equipped (a blank item counts as valid). */
export const isValidEffectFunction = (
	spec: ItemEffectSpec,
	fn: string | null | undefined
): boolean => parseEffectFunction(spec, fn).ok;

/**
 * The function the game receives for an equipped effect item: the item's own
 * text, or for a blank item the owner's checked text. "" when nothing may be
 * shown (an invalid item, a blank item without a valid text).
 */
export function effectiveEffectFunction(
	spec: ItemEffectSpec,
	fn: string | null | undefined,
	personalText?: string | null
): string {
	const parsed = parseEffectFunction(spec, fn);
	if (!parsed.ok) {
		return "";
	}
	if (parsed.value.text !== "") {
		return composeEffectFunction(parsed.value);
	}
	const own = normalizeItemText(personalText ?? "");
	if (own === "" || effectTextProblem(spec, own)) {
		return "";
	}
	return composeEffectFunction({ color: parsed.value.color, text: own });
}

/**
 * The function a public item view carries (shop, Black Market): the stored
 * function of a valid text item (a blank one stays `#RRGGBB|`, never an
 * owner's text), or of an item that plays TF2's own sound, so its tile shows no
 * play button. Null for every other item or an invalid function.
 */
export function publicEffectFunction(item: {
	function?: string | null;
	type?: string | null;
}): string | null {
	const spec = itemEffectOf(item.type);
	if (!spec) {
		return stockSoundFunction(item);
	}
	const parsed = parseEffectFunction(spec, item.function);
	return parsed.ok ? composeEffectFunction(parsed.value) : null;
}

const PLACEHOLDER_RE = /\{(name|team)\}/g;

/** A template with its placeholders filled ("{name} joined {team}"). */
export function renderEffectTemplate(
	text: string,
	values: { name: string; team?: string }
): string {
	// One pass: a player called "{team}" stays "{team}".
	return text.replace(PLACEHOLDER_RE, (_m, key: string) =>
		key === "name" ? values.name : (values.team ?? "")
	);
}
