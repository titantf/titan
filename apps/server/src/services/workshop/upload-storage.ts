// Where uploaded workshop sounds live. One small interface, one driver today:
// MongoDB GridFS in its own bucket (no new infrastructure; works in local
// development and in the tests). An R2 driver can implement the same three
// methods later (the buckets exist, no code uses them yet) and be returned
// from `uploadStorage()`; callers never see which one they talk to.
import { mongoose } from "@hype/db";

export interface UploadStorage {
	/** Remove the object. Not an error when it is already gone. */
	delete: (key: string) => Promise<void>;
	/** The whole object, or null when there is none (objects are at most ~1.5 MiB). */
	get: (key: string) => Promise<Uint8Array<ArrayBuffer> | null>;
	/** Store the object under `key`, replacing what was there. */
	put: (
		key: string,
		bytes: Uint8Array,
		meta: { contentType: string }
	) => Promise<void>;
}

/** GridFS bucket of workshop sounds (`workshop_audio.files` / `.chunks`). */
export const WORKSHOP_AUDIO_BUCKET = "workshop_audio";

/** MongoDB's "file not found" from GridFS `delete` (already gone: fine). */
const FILE_NOT_FOUND = /file not found/iu;

/**
 * An `UploadStorage` over its own GridFS bucket. Also the storage of the
 * page backgrounds (services/page-background/store.ts).
 */
export function gridFsStorage(bucketName: string): UploadStorage {
	const bucket = () => {
		const { db } = mongoose.connection;
		if (!db) {
			throw new Error("Upload storage: the database is not connected");
		}
		return new mongoose.mongo.GridFSBucket(db, { bucketName });
	};
	const remove = async (key: string) => {
		const files = bucket();
		const found = await files.find({ filename: key }).toArray();
		for (const file of found) {
			try {
				// biome-ignore lint/performance/noAwaitInLoops: one object per key in practice
				await files.delete(file._id);
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				if (!FILE_NOT_FOUND.test(message)) {
					throw error;
				}
			}
		}
	};
	return {
		delete: remove,
		async get(key) {
			const files = bucket();
			const [file] = await files
				.find({ filename: key })
				.sort({ uploadDate: -1 })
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
			await remove(key);
			const files = bucket();
			await new Promise<void>((resolve, reject) => {
				const stream = files.openUploadStream(key, {
					metadata: { contentType: meta.contentType },
				});
				stream.once("error", reject);
				stream.once("finish", () => resolve());
				stream.end(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length));
			});
		},
	};
}

let storage: UploadStorage = gridFsStorage(WORKSHOP_AUDIO_BUCKET);

/** The storage driver in use. */
export const uploadStorage = (): UploadStorage => storage;

/** Swap the driver (tests: a storage that fails). Returns the previous one. */
export function setUploadStorage(next: UploadStorage): UploadStorage {
	const previous = storage;
	storage = next;
	return previous;
}

/** Storage key of an upload's bytes. */
export const uploadKey = (uploadId: string): string =>
	`workshop/audio/${uploadId}.wav`;
