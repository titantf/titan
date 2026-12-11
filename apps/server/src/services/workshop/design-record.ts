// Shapes of the Item Designer on the server: what a submission request
// carries, what a design decides, and the stored `WorkshopDesign`.
import type {
	DesignerKindId,
	DesignValues,
} from "@hype/contracts/workshop-designer";
import type { DesignInput } from "@hype/contracts/workshop-designs";
import type { WorkshopDesign } from "@hype/db";

import type { ObjectId } from "./common";

/** The parts of a submission request the designer reads. */
export interface DesignSource {
	chatdyeColor?: string;
	designer?: DesignInput;
	itemName: string;
	itemType: string;
	namedyeBlu?: string;
	namedyeRed?: string;
	nametagColor?: string;
	type: string;
}

/** Submission fields a design decides. */
export interface DesignFields {
	itemFunction?: string;
	itemName?: string;
	itemType?: string;
}

export interface DesignRecord {
	color: string;
	durationMs: number;
	dyeBlu: string;
	dyeRed: string;
	kind: DesignerKindId;
	soundName: string;
	tagAfterName: boolean;
	/** A Name Tag's text, or the one line of a text kind. */
	tagText: string;
}

export interface DesignPlan {
	/** Overrides for the submission's item fields. */
	fields: DesignFields;
	/** Edit only: leave the stored `itemFunction` as it is. */
	keepItemFunction: boolean;
	/** The `WorkshopDesign` to write, or null when the stored one stays. */
	record: DesignRecord | null;
	/** The sound to attach in the submission's transaction. */
	uploadId: string | null;
}

export const blankDesign = (kind: DesignerKindId): DesignRecord => ({
	color: "",
	durationMs: 0,
	dyeBlu: "",
	dyeRed: "",
	kind,
	soundName: "",
	tagAfterName: false,
	tagText: "",
});

/** The values `designFunction` reads. */
export const valuesOf = (record: DesignRecord): DesignValues => ({
	color: record.color,
	durationMs: record.durationMs,
	dyeBlu: record.dyeBlu,
	dyeRed: record.dyeRed,
	soundName: record.soundName,
	text: record.tagText,
});

export type DesignDoc = WorkshopDesign & { _id: ObjectId };

export const recordOf = (doc: DesignDoc): DesignRecord => ({
	color: doc.color ?? "",
	durationMs: doc.durationMs ?? 0,
	dyeBlu: doc.dyeBlu ?? "",
	dyeRed: doc.dyeRed ?? "",
	kind: doc.kind as DesignerKindId,
	soundName: doc.soundName ?? "",
	tagAfterName: Boolean(doc.tagAfterName),
	tagText: doc.tagText ?? "",
});
