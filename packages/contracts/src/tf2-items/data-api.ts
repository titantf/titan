// HTTP shapes and limits of the TF2 item data (`/api/tf2-data`, #1404). The
// readers are public; the writers are for the GitHub job alone, which proves
// itself with the token GitHub signs for its run.

import { z } from "zod";

export const TF2_DATA_PATH = "/api/tf2-data";
export const TF2_DATA_PUBLISH_PATH = `${TF2_DATA_PATH}/publish`;

export const TF2_DATA_LIMITS = {
	/** The fourteen files as sent: about 2 MiB with gzip. */
	bodyBytes: 8 * 1024 * 1024,
	/** The same after unzipping: about 25 MiB. */
	jsonBytes: 64 * 1024 * 1024,
	pictureBytes: 512 * 1024,
	/** Paths in one POST /pictures/check. */
	picturePaths: 2000,
	/** The other JSON bodies after unzipping. */
	smallJsonBytes: 1024 * 1024,
} as const;

/** The audience the job asks GitHub for. */
export const TF2_DATA_AUDIENCE = "https://titan.tf";

/** The runs of our own workflows: the only link an alert may carry. */
export const TF2_DATA_RUN_URL =
	/^https:\/\/github\.com\/titantf\/titan\/actions\/runs\/\d{1,20}(?:\/attempts\/\d{1,4})?$/;

/**
 * A picture's path under tf2/ on the bucket: up to nine plain folders (an
 * icon's own path has six, below icons/) and a
 * .webp or .png file, in the ASCII letters, digits, "-" and "_" only.
 */
export const TF2_PICTURE_PATH =
	/^(?:[A-Za-z0-9_-]{1,100}\/){0,9}[A-Za-z0-9_-]{1,100}\.(?:webp|png)$/;
const MAX_PICTURE_PATH = 180;

export const tf2PicturePathSchema = z
	.string()
	.max(MAX_PICTURE_PATH)
	.regex(TF2_PICTURE_PATH, "Not a picture path");

export const tf2DataBuildSchema = z.number().int().min(1).max(2_000_000_000);

const countsSchema = z.record(z.string(), z.number().int().min(0));

/** GET /version. */
export const tf2DataVersionSchema = z.object({
	/** The game build the data was read from; null before the first publish. */
	build: tf2DataBuildSchema.nullable(),
	/** Entries per file. */
	counts: countsSchema,
	publishedAt: z.iso.datetime().nullable(),
});
export type Tf2DataVersion = z.infer<typeof tf2DataVersionSchema>;

/** POST /publish: the body. `files` is checked by checkTf2Data. */
export const tf2DataPublishSchema = z.strictObject({
	build: tf2DataBuildSchema,
	files: z.record(z.string().max(100), z.unknown()),
	/** Take the build again, or an older one. Skips no other check. */
	force: z.boolean().optional(),
});
export type Tf2DataPublish = z.infer<typeof tf2DataPublishSchema>;

/** POST /publish: 200. */
export const tf2DataPublishedSchema = z.object({
	counts: countsSchema,
	ok: z.literal(true),
	/** This build was published before; nothing was changed. */
	unchanged: z.literal(true).optional(),
});
export type Tf2DataPublished = z.infer<typeof tf2DataPublishedSchema>;

/** POST /publish: 422. */
export const tf2DataRefusedSchema = z.object({
	refused: z.array(z.string()).min(1),
});

/** POST /pictures/check: the body. */
export const tf2PictureCheckSchema = z.strictObject({
	paths: z.array(tf2PicturePathSchema).max(TF2_DATA_LIMITS.picturePaths),
});
/** POST /pictures/check: 200. */
export const tf2PictureCheckedSchema = z.object({
	/** Address of the picture folder: a stored path goes right after it. */
	base: z.url(),
	missing: z.array(z.string()),
});

/** PUT /pictures/<path>: 200. */
export const tf2PictureStoredSchema = z.object({
	ok: z.literal(true),
	url: z.url(),
});

/** POST /failed: the body. */
export const tf2DataFailedSchema = z.strictObject({
	message: z.string().max(2000),
	runUrl: z.string().regex(TF2_DATA_RUN_URL, "Not a run of titantf/titan"),
	step: z.string().min(1).max(100),
});
export type Tf2DataFailed = z.infer<typeof tf2DataFailedSchema>;

/** POST /failed: 200. */
export const tf2DataFailedAnswerSchema = z.object({ ok: z.literal(true) });
