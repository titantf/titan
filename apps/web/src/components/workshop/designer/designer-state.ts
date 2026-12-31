/**
 * What the Item Designer is editing, and what it turns into: the values a
 * preview reads, what is still missing, and the body of the submission.
 * Pure: the page component holds one of these in state.
 */

import {
	DEATH_RAGDOLL_LOOKS,
	DEATH_RAGDOLL_NAME_PREFIX,
	type DeathRagdollLook,
} from "@hype/contracts/death-ragdolls";
import {
	type FlairPiece,
	idOfPiece,
	pieceOfId,
} from "@hype/contracts/flair-piece";
import type { PieceKind } from "@hype/contracts/flair-piece-id";
import { finishPiece, PIECE_START } from "@hype/contracts/flair-piece-options";
import { normalizeItemText } from "@hype/contracts/item-text-rules";
import { readableStops } from "@hype/contracts/theme-readable";
import { parseTitleGradient } from "@hype/contracts/title-gradient";
import {
	DESIGNER_KINDS,
	type DesignerKind,
	type DesignerKindId,
	designerKind,
	designFunction,
	isLookKind,
	soundFunctionName,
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
import {
	titleItemName,
	titleLook,
	titleProblem,
	titleProblemText,
} from "@hype/contracts/workshop-titles";

import type { PreviewValues } from "./design-preview";
import { type CharColors, encodeTag } from "./tag-model";

/** A nameplate, a frame and a name style (#1630), as they are designed. */
export type PieceDrafts = {
	[Kind in PieceKind]: Extract<FlairPiece, { kind: Kind }>;
};

/** A picture the player made and uploaded, for a Trail, an Emote or a Badge. */
export interface MadePicture {
	/** The upload's id, which the submission sends. */
	id: string;
	url: string;
}

export interface DesignState {
	/** Name Tag: shown after the name. */
	afterName: boolean;
	/** The one colour of a tag, a chat dye or a text kind (6 hex digits). */
	color: string;
	dyeBlu: string;
	dyeRed: string;
	/** Looks of the website: the saved design each one was opened from. */
	editing: Partial<Record<PieceKind, string>>;
	/** The item's name, as typed (Name Tags and titles are named by their text). */
	itemName: string;
	kindId: DesignerKindId;
	/** Death Ragdoll: how the body looks. */
	look: DeathRagdollLook;
	/**
	 * Name Style: the colours as they were picked. The design holds them as they
	 * can be read by day and by night; correcting those again would drift.
	 */
	nameInk: string[];
	/** Paint Can: "RRGGBB" or a gradient spec, like `titleSpec`. */
	paintSpec: string;
	/** The picture of each kind that is one, kept while another is open. */
	pictures: Partial<Record<DesignerKindId, MadePicture>>;
	/** Looks of the website, each kept while another kind is open. */
	pieces: PieceDrafts;
	/** Item quality (the workshop's rarity). */
	quality: string;
	/** Name Tag: one colour per character of `tagText`. */
	tagColors: CharColors;
	/** Name Tag: the text without colour codes. */
	tagText: string;
	/**
	 * The colour of the text kinds and a Building Title (6 hex digits): any
	 * colour that reads on the game's chat box. Kept apart from `color`, the
	 * tag and dye colour.
	 */
	textColor: string;
	/** The line of each text kind and title, kept per kind. */
	texts: Partial<Record<DesignerKindId, string>>;
	/** Title: "RRGGBB" or a gradient spec (contracts/title-gradient). */
	titleSpec: string;
}

/** A change to the design, or what makes one from the design on the page. */
export type DesignPatch =
	Partial<DesignState> | ((old: DesignState) => Partial<DesignState>);

/** Id of the editor panel: focus goes there when the design is not finished. */
export const EDITOR_ID = "designer-editor";

export const INITIAL_DESIGN: DesignState = {
	afterName: false,
	color: "4bdeff",
	dyeBlu: "5885a2",
	dyeRed: "b8383b",
	editing: {},
	itemName: "",
	kindId: "name-tag",
	look: "Gold",
	// The colours PIECE_START.nameStyle is made of.
	nameInk: ["#4fe3d0", "#3a7bd5"],
	paintSpec: "sweep 6 FF6A3D FFB347 FFE08A",
	pictures: {},
	pieces: PIECE_START,
	quality: "Rare",
	tagColors: [],
	tagText: "",
	// Sky, one of the game's quick picks.
	textColor: "4bdeff",
	// A starting line per kind, so the preview shows something at once.
	texts: {
		"building-title": "Dispenser Here",
		"chat-bubble": "Need a hand here!",
		"dead-tag": "RIP",
		"gravestone-message": "I had one job",
		"join-message": "{name} kicked the door in",
		"join-team-message": "{name} now fights for {team}",
		"leave-message": "{name} has left the building",
		"prefix-divider": "»",
		"spectator-tag": "GHOST",
		title: "Rocket Man",
	},
	titleSpec: "sweep 7 4BDEFF FFE27A",
};

/* --------------------------- looks of the website -------------------------- */

/** The Flair id a design is worn under: as the player's own, or as an item. */
export const lookId = (
	state: DesignState,
	piece: PieceKind,
	made: boolean
): string => idOfPiece(finishPiece(state.pieces[piece]), made);

/** The state with a change to one of the three designs. */
export const withPiece =
	(piece: FlairPiece) =>
	({ pieces }: DesignState): Partial<DesignState> => ({
		pieces: { ...pieces, [piece.kind]: piece },
	});

/** The colours a saved name style was made of, as near as it still tells. */
function inkOf(day: readonly string[], night: readonly string[]): string[] {
	const same = readableStops(day, "night").join() === night.join();
	return [...(same ? day : night)];
}

/** A saved design on the page, ready to change; null when it is no design. */
export function openedPiece(
	state: DesignState,
	saved: { id: string; name: string; piece: string }
): (Partial<DesignState> & { kindId: DesignerKindId }) | null {
	const piece = pieceOfId(saved.piece);
	const kind = DESIGNER_KINDS.find((one) => one.piece === piece?.kind);
	if (!(piece && kind)) {
		return null;
	}
	return {
		...withPiece(piece)(state),
		...(piece.kind === "nameStyle"
			? { nameInk: inkOf(piece.day, piece.night) }
			: {}),
		editing: { ...state.editing, [piece.kind]: saved.id },
		itemName: saved.name,
		kindId: kind.id,
	};
}

/** The id of the look in a preview: a ragdoll's, or a design as an item. */
function lookOfKind(state: DesignState, kind: DesignerKind): string {
	if (kind.piece) {
		return lookId(state, kind.piece, true);
	}
	return kind.needs === "ragdoll" ? state.look : "";
}

/* --------------------------------- pictures -------------------------------- */

const UPLOAD_ID = /([0-9a-f]{32})\.webp$/;

/** The upload behind an address of the studio, or null when it is none. */
export function uploadedPicture(url: string): MadePicture | null {
	const id = UPLOAD_ID.exec(url)?.[1];
	return id ? { id, url } : null;
}

/** What shows on the website only: its looks, and a Badge. */
export const isSiteKind = (kind: DesignerKind): boolean =>
	isLookKind(kind) || kind.picture?.folder === null;

/* ---------------------------------- text ---------------------------------- */

/** The line of the current text kind or title. */
export const lineOf = (state: DesignState): string =>
	state.texts[state.kindId] ?? "";

/** A Name Tag's text with its colour codes, a text kind's line or a title. */
export function designText(state: DesignState, kind: DesignerKind): string {
	if (kind.needs === "tag") {
		return encodeTag(state.tagText, state.tagColors, state.color);
	}
	return kind.needs === "text" || kind.needs === "title"
		? normalizeItemText(lineOf(state))
		: "";
}

/** The colour or gradient spec of a Title or a Paint Can, null for the rest. */
function specOf(state: DesignState, kind: DesignerKind): string | null {
	if (kind.needs === "paint") {
		return state.paintSpec;
	}
	return kind.title?.gradient ? state.titleSpec : null;
}

/** The gradient spec of a Title or a Paint Can that has one, else "". */
function kindGradient(state: DesignState, kind: DesignerKind): string {
	const spec = specOf(state, kind);
	return spec && parseTitleGradient(spec) ? spec : "";
}

/**
 * The one colour of the kind: the text colour for a text kind and a Building
 * Title, white for a callout of the game, a gradient's first colour.
 */
export function kindColor(state: DesignState, kind: DesignerKind): string {
	if (kind.fixedColor) {
		return kind.fixedColor;
	}
	const spec = specOf(state, kind);
	if (spec !== null) {
		return (parseTitleGradient(spec)?.stops[0] ?? spec).toLowerCase();
	}
	return kind.needs === "text" || kind.needs === "title"
		? state.textColor
		: state.color;
}

/**
 * The colour the item's picture is painted in: one hex, `red,blu` for a Name
 * Dye, or a Title's gradient spec. For a state's preview values and for a
 * stored design.
 */
export const artColorOf = (
	kind: DesignerKind,
	v: Pick<PreviewValues, "color" | "dyeBlu" | "dyeRed" | "gradient">
): string =>
	kind.needs === "team-colors"
		? `${v.dyeRed},${v.dyeBlu}`
		: v.gradient || v.color;

export const previewValues = (
	state: DesignState,
	kind: DesignerKind
): PreviewValues => ({
	color: kindColor(state, kind),
	dyeBlu: state.dyeBlu,
	dyeRed: state.dyeRed,
	gradient: kindGradient(state, kind),
	look: lookOfKind(state, kind),
	picture: state.pictures[kind.id]?.url ?? "",
	tagAfterName: state.afterName,
	tagText: designText(state, kind),
});

/** A name offered while the player has not typed one. */
export function suggestedName(state: DesignState, kind: DesignerKind): string {
	if (kind.needs === "tag") {
		return `${TAG_ITEM_PREFIX}${tagPlainText(designText(state, kind))}`.trim();
	}
	if (kind.needs === "ragdoll") {
		return `${DEATH_RAGDOLL_NAME_PREFIX}${DEATH_RAGDOLL_LOOKS[state.look]}`;
	}
	const line = lineOf(state).trim();
	if (kind.needs === "title") {
		return line ? titleItemName(kind, designText(state, kind)) : "";
	}
	return kind.needs === "text" && line ? `${kind.label}: ${line}` : "";
}

/** Name Tags and titles: the item is named by its own text. */
export const namesItself = (kind: DesignerKind): boolean =>
	kind.needs === "tag" || kind.needs === "title";

/** The item's name: what was typed, else the suggestion. */
export const itemNameOf = (state: DesignState, kind: DesignerKind): string =>
	(namesItself(kind) ? "" : state.itemName.trim()) ||
	suggestedName(state, kind);

/** The name on the item's card: a Name Tag and a title show only their text. */
export function cardNameOf(state: DesignState, kind: DesignerKind): string {
	if (kind.needs === "tag") {
		return state.tagText;
	}
	return kind.needs === "title"
		? designText(state, kind)
		: itemNameOf(state, kind);
}

/** What is wrong with a title's colours, in plain words, or null. */
export function titleColorProblem(
	state: DesignState,
	kind: DesignerKind
): string | null {
	const gradient = kindGradient(state, kind);
	const look = titleLook(
		kind,
		gradient ? { gradient } : { color: kindColor(state, kind) }
	);
	if (look.problem === null) {
		return null;
	}
	if (look.problem === "missing") {
		return "Pick a colour first.";
	}
	return gradient
		? "Pick brighter colours: one of these is too dark to read in the game."
		: "Pick a brighter colour: this one is too dark to read in the game.";
}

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
	if (kind.needs === "title") {
		const problem = titleProblem(kind, text);
		return problem
			? titleProblemText(kind, problem)
			: titleColorProblem(state, kind);
	}
	if (kind.needs === "text") {
		const problem = textProblem(kind, text);
		if (problem) {
			return textProblemText(kind, problem, text);
		}
		if (!textKindColor(kindColor(state, kind))) {
			return "Pick a brighter colour: this one is too dark to read in game chat.";
		}
	}
	if (kind.needs === "sound" && !hasSound) {
		return "Choose a sound file first.";
	}
	if (kind.needs === "picture" && !state.pictures[kind.id]) {
		return "Make a picture first.";
	}
	return itemNameOf(state, kind) ? null : "Give the item a name.";
}

/** What the game files of a Trail or an Emote are called; "" without a picture. */
function pictureFileName(state: DesignState, kind: DesignerKind): string {
	const picture = state.pictures[kind.id];
	return picture ? soundFunctionName(itemNameOf(state, kind), picture.id) : "";
}

/** The store item's `function` (sounds and pictures: once uploaded). */
export const functionPreview = (
	state: DesignState,
	kind: DesignerKind
): string =>
	designFunction(kind, {
		color: kindColor(state, kind),
		dyeBlu: state.dyeBlu,
		dyeRed: state.dyeRed,
		gradient: kindGradient(state, kind),
		look: lookOfKind(state, kind),
		soundName: pictureFileName(state, kind),
		text: designText(state, kind),
	});

/** A gradient, or one colour when there is none, for the submission body. */
function paintInput(
	state: DesignState,
	kind: DesignerKind
): Pick<DesignInput, "color" | "gradient"> {
	const gradient = kindGradient(state, kind);
	return gradient ? { gradient } : { color: kindColor(state, kind) };
}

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
		input.color = kindColor(state, kind);
		input.tagText = designText(state, kind);
	} else if (kind.needs === "title") {
		Object.assign(input, paintInput(state, kind));
		input.tagText = designText(state, kind);
	} else if (kind.needs === "paint") {
		Object.assign(input, paintInput(state, kind));
	} else if (kind.needs === "ragdoll" || kind.needs === "piece") {
		input.look = lookOfKind(state, kind);
	} else if (kind.needs === "picture") {
		input.picture = state.pictures[kind.id]?.id;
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
