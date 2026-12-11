// zod request schemas of the Item Designer (the `designer` part of a
// submission, the sound upload form, staff removal).
import { staffReasonSchema } from "@hype/contracts/admin";
import { DESIGNER_KIND_IDS } from "@hype/contracts/workshop-designer";
import { z } from "zod";

import { objectId } from "../../lib/http";

const HEX_COLOR = /^#?[0-9a-f]{6}$/iu;
const LEADING_HASH = /^#/u;

const hexColor = z
	.string()
	.regex(HEX_COLOR, "Invalid colour")
	.transform((s) => s.replace(LEADING_HASH, "").toLowerCase());

const kindId = z.enum(DESIGNER_KIND_IDS);

/** `designer` of `POST /submissions`: what was made in the Item Designer. */
export const designerBody = z.object({
	color: hexColor.optional(),
	dyeBlu: hexColor.optional(),
	dyeRed: hexColor.optional(),
	kind: kindId,
	tagAfterName: z.boolean().optional(),
	/** With `#rrggbb` codes; checked against the game's limit in the service. */
	tagText: z.string().max(200).optional(),
	uploadId: objectId.optional(),
});

/** `POST /uploads/audio` (multipart): the cut WAV and the kind it is for. */
export const audioUploadForm = z.object({
	file: z.instanceof(File, { message: "Send the sound as a file" }),
	kind: kindId,
});

export const audioQuery = z.object({
	download: z.enum(["0", "1"]).optional(),
});

/** Staff removal: the reason goes to the staff audit log. */
export const removeUploadBody = staffReasonSchema;

export const uploadResult = z.object({
	bytes: z.number().int(),
	durationMs: z.number().int(),
	id: z.string(),
	kind: kindId,
	sampleRate: z.number().int(),
	sha256: z.string(),
});
