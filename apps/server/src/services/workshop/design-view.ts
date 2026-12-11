// `WorkshopDetail.design`: what a submission's designed item looks like to
// this viewer (the chat preview's values, the sound and what the viewer may
// do with it).
import {
	designerKindForItemType,
	isSoundKind,
	isTextKind,
} from "@hype/contracts/workshop-designer";
import type { WorkshopDesignView } from "@hype/contracts/workshop-designs";
import { hex6, parseTagItemName } from "@hype/contracts/workshop-tags";
import { WorkshopDesignModel, WorkshopUploadModel } from "@hype/db";

import type { Actor, ObjectId } from "./common";
import type { DesignDoc } from "./design-record";
import { recordOf } from "./design-record";
import { audioView } from "./upload-access";
import type { UploadDoc } from "./uploads";

interface SubmissionForView {
	_id: ObjectId;
	deleted?: boolean | null;
	itemFunction?: string | null;
	itemName?: string | null;
	itemType?: string | null;
	result?: string | null;
	type?: string | null;
	userId: unknown;
}

/**
 * Colour items stored before designs existed: read from the item fields.
 * Their Name Dye `function` is `blu,red` (the old, wrong order).
 */
function legacyView(submission: SubmissionForView): WorkshopDesignView | null {
	const kind = designerKindForItemType(submission.itemType ?? "");
	const fn = submission.itemFunction ?? "";
	if (
		submission.type !== "Item" ||
		!kind ||
		isSoundKind(kind) ||
		isTextKind(kind) ||
		!fn
	) {
		return null;
	}
	const view: WorkshopDesignView = {
		audio: null,
		color: "",
		dyeBlu: "",
		dyeRed: "",
		kind: kind.id,
		soundName: "",
		tagAfterName: false,
		tagText: "",
	};
	if (kind.needs === "team-colors") {
		const [blu, red] = fn.split(",");
		const dyeBlu = hex6(blu);
		const dyeRed = hex6(red);
		return dyeBlu && dyeRed ? { ...view, dyeBlu, dyeRed } : null;
	}
	const color = hex6(fn);
	if (!color) {
		return null;
	}
	if (kind.needs === "tag") {
		const tag = parseTagItemName(submission.itemName ?? "");
		return {
			...view,
			color,
			tagAfterName: tag.afterName,
			tagText: tag.text,
		};
	}
	return { ...view, color };
}

/** `WorkshopDetail.design` for this viewer. */
export async function loadDesignView(
	submission: SubmissionForView,
	actor: Actor | null
): Promise<WorkshopDesignView | null> {
	const doc = await WorkshopDesignModel.findOne({
		workshopId: submission._id,
	}).lean<DesignDoc>();
	if (!doc) {
		return legacyView(submission);
	}
	const upload = doc.uploadId
		? await WorkshopUploadModel.findById(doc.uploadId).lean<UploadDoc>()
		: null;
	const record = recordOf(doc);
	return {
		audio: upload ? audioView(upload, actor, submission) : null,
		color: record.color,
		dyeBlu: record.dyeBlu,
		dyeRed: record.dyeRed,
		kind: record.kind,
		soundName: record.soundName,
		tagAfterName: record.tagAfterName,
		tagText: record.tagText,
	};
}
