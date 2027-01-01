// Where the server keeps uploaded files. One small interface, one driver
// today: MongoDB GridFS, one bucket per use (no new infrastructure; works in
// local development and in the tests). An R2 driver can implement the same
// three methods later (the buckets exist, no code uses them yet); callers
// never see which one they talk to. Users: workshop sounds
// (services/workshop/upload-storage.ts) and the updates hub's re-hosted
// pictures (services/updates/media.ts).
import { mongoose } from "@hype/db";

import { logEvent } from "./request-log";

export interface UploadStorage {
	/** Remove the object. Not an error when it is already gone. */
	delete: (key: string) => Promise<void>;
	/** The whole object, or null when there is none (objects are at most ~1.5 MiB). */
	get: (key: string) => Promise<Uint8Array<ArrayBuffer> | null>;
	/**
	 * Store the object under `key`, replacing what was there. What was there is
	 * served until the new one is complete, and stays when storing it fails.
	 */
	put: (
		key: string,
		bytes: Uint8Array,
		meta: { contentType: string }
	) => Promise<void>;
}

/** MongoDB's "file not found" from GridFS `delete` (already gone: fine). */
const FILE_NOT_FOUND = /file not found/i;

/** A GridFS bucket as upload storage. */
export function gridFsStorage(bucketName: string): UploadStorage {
	const bucket = () => {
		const { db } = mongoose.connection;
		if (!db) {
			throw new Error("Upload storage: the database is not connected");
		}
		return new mongoose.mongo.GridFSBucket(db, { bucketName });
	};
	const removeFiles = async (ids: mongoose.mongo.ObjectId[]) => {
		const files = bucket();
		for (const id of ids) {
			try {
				// biome-ignore lint/performance/noAwaitInLoops: one object per key in practice
				await files.delete(id);
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				if (!FILE_NOT_FOUND.test(message)) {
					throw error;
				}
			}
		}
	};
	const idsOf = async (key: string) => {
		const found = await bucket().find({ filename: key }).toArray();
		return found.map((file) => file._id);
	};
	return {
		async delete(key) {
			await removeFiles(await idsOf(key));
		},
		async get(key) {
			const files = bucket();
			const [file] = await files
				.find({ filename: key })
				.sort({ uploadDate: -1, _id: -1 })
				.limit(1)
				.toArray();
			if (!file) {
				return null;
			}
			const chunks: Buffer[] = [];
			for await (const chunk of files.openDownloadStream(file._id)) {
				chunks.push(chunk as Buffer);
			}
			return new Uint8Array(Buffer.concat(chunks));
		},
		async put(key, bytes, meta) {
			const before = await idsOf(key);
			const stream = bucket().openUploadStream(key, {
				metadata: { contentType: meta.contentType },
			});
			// Clean-up that fails is only noted: `get` serves the newest file, and
			// the next `put` or `delete` of the key takes what is left.
			const tidy = (ids: mongoose.mongo.ObjectId[]) =>
				removeFiles(ids).catch((error: unknown) => {
					logEvent("warn", { action: "upload_storage.leftover", key }, error);
				});
			try {
				await new Promise<void>((resolve, reject) => {
					stream.once("error", reject);
					stream.once("finish", () => resolve());
					stream.end(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length));
				});
			} catch (error) {
				await tidy([stream.id]);
				throw error;
			}
			await tidy(before);
		},
	};
}
