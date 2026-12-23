// Item pictures of the TF2 item data (#1404): skins, war paints, taunts and
// new items, sent by the job and kept in the media bucket under tf2/. The
// bucket has no quick way to ask what it holds, so every stored picture has
// a row; the row is written after the picture, never before.

import {
	TF2_DATA_LIMITS,
	tf2PicturePathSchema,
} from "@hype/contracts/tf2-items/data-api";
import { TF2_PICTURE_PREFIX } from "@hype/contracts/tf2-items/data-files";
import { Tf2DataPictureModel } from "@hype/db";

import { HttpError } from "../../../lib/errors";
import { type MediaBucket, mediaBucket } from "../../media/storage";
import { isAnimated, sniffPicture } from "../../page-background/sniff";

const TYPE_OF_ENDING: Readonly<Record<string, "image/png" | "image/webp">> = {
	png: "image/png",
	webp: "image/webp",
};

function requireBucket(): MediaBucket {
	const bucket = mediaBucket();
	if (!bucket) {
		throw new HttpError(
			503,
			"MEDIA_NOT_SET_UP",
			"The server has no media bucket for item pictures"
		);
	}
	return bucket;
}

/** Which of the pictures are not stored yet, and where stored ones are. */
export async function missingPictures(
	paths: readonly string[]
): Promise<{ base: string; missing: string[] }> {
	const base = requireBucket().publicUrl(TF2_PICTURE_PREFIX);
	const rows = await Tf2DataPictureModel.find({ _id: { $in: [...paths] } })
		.select({ _id: 1 })
		.lean<{ _id: string }[]>();
	const stored = new Set(rows.map((row) => row._id));
	return {
		base,
		missing: [...new Set(paths)].filter((path) => !stored.has(path)),
	};
}

/**
 * Stores one picture. The path's ending, the declared type and the bytes
 * must all say the same type; the bytes decide.
 */
export async function storePicture(
	path: string,
	declared: string | undefined,
	bytes: Uint8Array
): Promise<{ url: string }> {
	const bucket = requireBucket();
	const safePath = tf2PicturePathSchema.parse(path);
	if (bytes.byteLength > TF2_DATA_LIMITS.pictureBytes) {
		throw new HttpError(
			413,
			"PAYLOAD_TOO_LARGE",
			`A picture is at most ${TF2_DATA_LIMITS.pictureBytes / 1024} KB`
		);
	}
	const type = TYPE_OF_ENDING[safePath.slice(safePath.lastIndexOf(".") + 1)];
	if (
		!type ||
		declared !== type ||
		sniffPicture(bytes) !== type ||
		isAnimated(bytes, type)
	) {
		throw new HttpError(
			415,
			"NOT_A_PICTURE",
			"Send a still WebP or PNG whose type matches its path"
		);
	}
	const key = `${TF2_PICTURE_PREFIX}${safePath}`;
	await bucket.storage.put(key, bytes, { contentType: type });
	await Tf2DataPictureModel.updateOne(
		{ _id: safePath },
		{ $set: { bytes: bytes.byteLength, storedAt: new Date(), type } },
		{ upsert: true }
	);
	return { url: bucket.publicUrl(key) };
}
