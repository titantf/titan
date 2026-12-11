/**
 * What the Item Designer is editing, and what it turns into: the values a
 * preview reads, what is still missing, and the body of the submission.
 * Pure: the page component holds one of these in state.
 */

import { normalizeItemText } from "@hype/contracts/item-text-rules";
import type {
	DesignerKind,
	DesignerKindId,
} from "@hype/contracts/workshop-designer";
import {
	designerKind,
	designFunction,
} from "@hype/contracts/workshop-designer";
import type { DesignInput } from "@hype/contracts/workshop-designs";
import {
	TAG_ITEM_PREFIX,
	TAG_PROBLEM_TEXT,
	tagPlainText,
	tagProblem,
} from "@hype/contracts/workshop-tags";
import {
	textKindColor,
	textProblem,
	textProblemText,
} from "@hype/contracts/workshop-text";

import type { PreviewValues } from "./design-preview";
import type { CharColors } from "./tag-model";
import { encodeTag } from "./tag-model";

export interface DesignState {
	/** Name Tag: shown after the name. */
	afterName: boolean;
	/** The one colour of a tag, a chat dye or a text kind (6 hex digits). */
	color: string;
	dyeBlu: string;
	dyeRed: string;
	/** The item's name, as typed (a Name Tag is named by its text). */
	itemName: string;
	kindId: DesignerKindId;
	/** Item quality (the workshop's rarity). */
	quality: string;
	/** Name Tag: one colour per character of `tagText`. */
	tagColors: CharColors;
	/** Name Tag: the text without colour codes. */
	tagText: string;
	/**
	 * The colour of the text kinds: one of the game's 16 (6 hex digits). Kept
	 * apart from `color`, which a tag or a dye may set to any colour.
	 */
	textColor: string;
	/** The line of each text kind, kept per kind. */
	texts: Partial<Record<DesignerKindId, string>>;
}

/** Id of the editor panel: focus goes there when the design is not finished. */
export const EDITOR_ID = "designer-editor";

export const INITIAL_DESIGN: DesignState = {
	afterName: false,
	color: "4bdeff",
	dyeBlu: "5885a2",
	dyeRed: "b8383b",
	itemName: "",
	kindId: "name-tag",
	quality: "Rare",
	tagColors: [],
	tagText: "",
	// Sky, from the game's palette.
	textColor: "4bdeff",
	// A starting line per kind, so the preview shows something at once.
	texts: {
		"dead-tag": "RIP",
		"join-message": "{name} kicked the door in",
		"join-team-message": "{name} now fights for {team}",
		"leave-message": "{name} has left the building",
		"prefix-divider": "»",
		"spectator-tag": "GHOST",
	},
};

/** The line of the current text kind. */
export const lineOf = (state: DesignState): string =>
	state.texts[state.kindId] ?? "";

/** A Name Tag's text with its colour codes, or a text kind's line. */
export function designText(state: DesignState, kind: DesignerKind): string {
	if (kind.needs === "tag") {
		return encodeTag(state.tagText, state.tagColors, state.color);
	}
	return kind.needs === "text" ? normalizeItemText(lineOf(state)) : "";
}

/** The one colour of the kind: the text colour for a text kind. */
export const kindColor = (state: DesignState, kind: DesignerKind): string =>
	kind.needs === "text" ? state.textColor : state.color;

export const previewValues = (
	state: DesignState,
	kind: DesignerKind
): PreviewValues => ({
	color: kindColor(state, kind),
	dyeBlu: state.dyeBlu,
	dyeRed: state.dyeRed,
	tagAfterName: state.afterName,
	tagText: designText(state, kind),
});

/** A name offered while the player has not typed one. */
export function suggestedName(state: DesignState, kind: DesignerKind): string {
	if (kind.needs === "tag") {
		return `${TAG_ITEM_PREFIX}${tagPlainText(designText(state, kind))}`.trim();
	}
	const line = lineOf(state).trim();
	return kind.needs === "text" && line ? `${kind.label}: ${line}` : "";
}

/** The item's name: what was typed, else the suggestion. */
export const itemNameOf = (state: DesignState, kind: DesignerKind): string =>
	(kind.needs === "tag" ? "" : state.itemName.trim()) ||
	suggestedName(state, kind);

/**
 * What is still wrong with the design, in plain words, or null when it can
 * be submitted. `hasSound`: a sound file is loaded (sound kinds).
 */
export function designProblem(
	state: DesignState,
	kind: DesignerKind,
	hasSound: boolean
): string | null {
	const text = designText(state, kind);
	if (kind.needs === "tag") {
		const problem = tagProblem(text);
		return problem ? TAG_PROBLEM_TEXT[problem] : null;
	}
	if (kind.needs === "text") {
		const problem = textProblem(kind, text);
		if (problem) {
			return textProblemText(kind, problem, text);
		}
		if (!textKindColor(state.textColor)) {
			return "Pick one of the game's 16 colours.";
		}
	}
	if (kind.needs === "sound" && !hasSound) {
		return "Choose a sound file first.";
	}
	return itemNameOf(state, kind) ? null : "Give the item a name.";
}

/** The store item's `function`, as staff will copy it (sounds: once uploaded). */
export const functionPreview = (
	state: DesignState,
	kind: DesignerKind
): string =>
	designFunction(kind, {
		color: kindColor(state, kind),
		dyeBlu: state.dyeBlu,
		dyeRed: state.dyeRed,
		text: designText(state, kind),
	});

/** `designer` of the submission body. */
export function designInput(
	state: DesignState,
	uploadId: string | null
): DesignInput {
	const kind = designerKind(state.kindId);
	const input: DesignInput = { kind: kind.id };
	if (kind.needs === "tag") {
		input.color = state.color;
		input.tagText = designText(state, kind);
		input.tagAfterName = state.afterName;
	} else if (kind.needs === "text") {
		input.color = state.textColor;
		input.tagText = designText(state, kind);
	} else if (kind.needs === "color") {
		input.color = state.color;
	} else if (kind.needs === "team-colors") {
		input.dyeRed = state.dyeRed;
		input.dyeBlu = state.dyeBlu;
	} else if (uploadId) {
		input.uploadId = uploadId;
	}
	return input;
}
