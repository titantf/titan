// The Item Designer on the server: turn the `designer` part of a submission
// into the item fields staff copy into the store item, keep the design of a
// submission (`WorkshopDesign`) and attach its sound. The detail page's view
// of a design is in ./design-view.
//
// A design is written once, when the submission is created. Later edits
// (`PATCH /submissions/:id`) change the title, description, tags and the
// item's quality, never the designed part: `planEditedDesign` puts the stored
// values back over whatever the form sent.
import { normalizeItemText } from "@hype/contracts/item-text-rules";
import type { DesignerKind } from "@hype/contracts/workshop-designer";
import {
	designerKind,
	designerKindForItemType,
	designFunction,
	isSoundKind,
	isTextKind,
	soundFunctionName,
} from "@hype/contracts/workshop-designer";
import type { DesignInput } from "@hype/contracts/workshop-designs";
import {
	decodeTagText,
	encodeTagText,
	hex6,
	parseTagItemName,
	TAG_PROBLEM_TEXT,
	tagItemName,
	tagProblem,
} from "@hype/contracts/workshop-tags";
import {
	textKindColor,
	textProblem,
	textProblemText,
} from "@hype/contracts/workshop-text";
import { WorkshopDesignModel } from "@hype/db";
import type { Actor, ClientSession, ObjectId } from "./common";
import { WorkshopError } from "./common";
import type {
	DesignDoc,
	DesignFields,
	DesignPlan,
	DesignRecord,
	DesignSource,
} from "./design-record";
import { blankDesign as blank, recordOf, valuesOf } from "./design-record";
import type { UploadDoc } from "./uploads";
import { attachUpload, findAttachableUpload } from "./uploads";

const invalid = (code: string, message: string) =>
	new WorkshopError(422, code, message);

const requireColor = (raw: string | undefined, what: string): string => {
	const color = hex6(raw);
	if (!color) {
		throw invalid("DESIGN_COLOR_REQUIRED", `Pick ${what}`);
	}
	return color;
};

function designedTag(input: DesignInput): DesignRecord {
	const color = requireColor(input.color, "the tag's colour");
	// Re-encode: lower-case codes, no code that changes nothing.
	const text = encodeTagText(decodeTagText(input.tagText ?? "", color), color);
	const problem = tagProblem(text);
	if (problem) {
		throw invalid("TAG_INVALID", TAG_PROBLEM_TEXT[problem]);
	}
	return {
		...blank("name-tag"),
		color,
		tagAfterName: Boolean(input.tagAfterName),
		tagText: text,
	};
}

/**
 * A text kind (Hud Title, Join Message…): one colour of the game's palette
 * and one line that passes the game's rules for the type (`textProblem`:
 * length, plain text, the word filter, `{name}` in a message).
 */
function designedText(kind: DesignerKind, input: DesignInput): DesignRecord {
	requireColor(input.color, "the colour");
	const color = textKindColor(input.color);
	if (!color) {
		throw invalid(
			"DESIGN_COLOR_NOT_IN_PALETTE",
			"Pick one of the 16 colours the game shows"
		);
	}
	const text = normalizeItemText(input.tagText ?? "");
	const problem = textProblem(kind, text);
	if (problem) {
		throw invalid(
			`TEXT_${problem.toUpperCase().replaceAll("-", "_")}`,
			textProblemText(kind, problem, text)
		);
	}
	return { ...blank(kind.id), color, tagText: text };
}

/** The design of a kind without a sound, from the designer's input. */
function designedRecord(kind: DesignerKind, input: DesignInput): DesignRecord {
	switch (kind.needs) {
		case "tag":
			return designedTag(input);
		case "text":
			return designedText(kind, input);
		case "team-colors":
			return {
				...blank(kind.id),
				dyeBlu: requireColor(input.dyeBlu, "the BLU colour"),
				dyeRed: requireColor(input.dyeRed, "the RED colour"),
			};
		default:
			return {
				...blank(kind.id),
				color: requireColor(input.color, "the chat colour"),
			};
	}
}

/**
 * The text kinds exist only as designs: saving one without its design
 * (the normal form, an old client) would skip their rules.
 */
function requireDesignFor(source: DesignSource): void {
	const kind = designerKindForItemType(source.itemType);
	if (source.type === "Item" && kind && isTextKind(kind)) {
		throw invalid(
			"DESIGN_REQUIRED",
			`Make a ${kind.label} in the Item Designer`
		);
	}
}

function fieldsFor(
	kind: DesignerKind,
	record: DesignRecord,
	itemName: string
): DesignFields {
	return {
		itemFunction: designFunction(kind, valuesOf(record)),
		itemName:
			kind.needs === "tag"
				? tagItemName(record.tagText, record.tagAfterName)
				: itemName,
		itemType: kind.itemType,
	};
}

/**
 * Colour items sent with the old colour fields (`nametagColor`,
 * `namedyeRed`…, no `designer`): the same design, read from those fields.
 * Null when the request carries no colour for its item type.
 */
function legacyRecord(source: DesignSource): DesignRecord | null {
	const kind = designerKindForItemType(source.itemType);
	if (
		source.type !== "Item" ||
		!kind ||
		isSoundKind(kind) ||
		isTextKind(kind)
	) {
		return null;
	}
	if (kind.needs === "tag") {
		const color = hex6(source.nametagColor);
		if (!color) {
			return null;
		}
		const tag = parseTagItemName(source.itemName);
		return {
			...blank(kind.id),
			color,
			tagAfterName: tag.afterName,
			tagText: tag.text,
		};
	}
	if (kind.needs === "team-colors") {
		const dyeRed = hex6(source.namedyeRed);
		const dyeBlu = hex6(source.namedyeBlu);
		return dyeRed && dyeBlu ? { ...blank(kind.id), dyeBlu, dyeRed } : null;
	}
	const color = hex6(source.chatdyeColor);
	return color ? { ...blank(kind.id), color } : null;
}

/**
 * Plan the design of a new submission. Throws 422 when the designed item
 * is not complete (a tag without text, a dye without a colour, a sound
 * that is not the player's own unattached upload).
 */
export async function planNewDesign(
	actor: Actor,
	source: DesignSource
): Promise<DesignPlan | null> {
	const input = source.designer;
	if (!input) {
		requireDesignFor(source);
		const record = legacyRecord(source);
		return record
			? { fields: {}, keepItemFunction: false, record, uploadId: null }
			: null;
	}
	if (source.type !== "Item") {
		throw invalid(
			"DESIGN_NEEDS_ITEM",
			"A designed item is submitted as an Item"
		);
	}
	const kind = designerKind(input.kind);
	const itemName = source.itemName.trim();
	if (kind.needs !== "tag" && !itemName) {
		throw invalid("MISSING_FIELDS", "Give the item a name");
	}
	if (kind.needs !== "sound") {
		const record = designedRecord(kind, input);
		return {
			fields: fieldsFor(kind, record, itemName),
			keepItemFunction: false,
			record,
			uploadId: null,
		};
	}
	if (!input.uploadId) {
		throw invalid("UPLOAD_REQUIRED", `A ${kind.label} needs its sound`);
	}
	const upload = await findAttachableUpload(actor, input.uploadId, kind.id);
	const uploadId = String(upload._id);
	const record: DesignRecord = {
		...blank(kind.id),
		durationMs: upload.durationMs,
		soundName: soundFunctionName(itemName, uploadId),
	};
	return {
		fields: fieldsFor(kind, record, itemName),
		keepItemFunction: false,
		record,
		uploadId,
	};
}

/**
 * Plan an edit. A submission with a design keeps it: its item type, name
 * tag text, colours, sound and `function` come from the stored design,
 * whatever the form sent. Without a design, the old colour fields still
 * work; a form that sends none of them leaves the stored `function` alone.
 */
export async function planEditedDesign(
	workshopId: ObjectId,
	source: DesignSource
): Promise<DesignPlan | null> {
	const doc = await WorkshopDesignModel.findOne({
		workshopId,
	}).lean<DesignDoc>();
	const legacy = legacyRecord(source);
	if (doc) {
		if (source.type !== "Item") {
			throw invalid(
				"DESIGN_LOCKED",
				"This was made in the Item Designer and stays an item"
			);
		}
		const stored = recordOf(doc);
		const kind = designerKind(stored.kind);
		// Old clients still change a colour design through the colour fields.
		const record = legacy && legacy.kind === stored.kind ? legacy : null;
		return {
			fields: fieldsFor(
				kind,
				record ?? stored,
				source.itemName.trim() || kind.label
			),
			keepItemFunction: false,
			record,
			uploadId: null,
		};
	}
	requireDesignFor(source);
	if (legacy) {
		return {
			fields: {},
			keepItemFunction: false,
			record: legacy,
			uploadId: null,
		};
	}
	const kind = designerKindForItemType(source.itemType);
	return source.type === "Item" && kind
		? { fields: {}, keepItemFunction: true, record: null, uploadId: null }
		: null;
}

/** The submission's item fields with the plan applied. */
export function withDesign<T extends DesignFields>(
	base: T,
	plan: DesignPlan | null
): T | Omit<T, "itemFunction"> {
	if (!plan) {
		return base;
	}
	const merged = { ...base, ...plan.fields };
	if (plan.keepItemFunction) {
		const { itemFunction: _kept, ...rest } = merged;
		return rest;
	}
	return merged;
}

/** Write the design and attach its sound, inside the submission's transaction. */
export async function saveDesign(
	session: ClientSession,
	actor: Actor,
	workshopId: ObjectId,
	plan: DesignPlan | null
): Promise<void> {
	if (!plan?.record) {
		return;
	}
	let upload: UploadDoc | null = null;
	if (plan.uploadId) {
		upload = await attachUpload(session, {
			actor,
			kind: plan.record.kind,
			submissionId: workshopId,
			uploadId: plan.uploadId,
		});
	}
	// Upsert: an edit through the old colour fields replaces the colours of
	// the one design a submission has (unique on `workshopId`).
	await WorkshopDesignModel.updateOne(
		{ workshopId },
		{ $set: { ...plan.record, uploadId: upload?._id ?? null } },
		{ session, upsert: true }
	);
}
